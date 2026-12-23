import { cup } from "@domino-poker/shared";
import { keyOf } from "../publicKey";

/**
 * A cup of any size as the live topics tell it, played up to a stage: for
 * tests that need a field no recording has. The draw is even and the seat
 * order decides, so every run gives the same cup.
 */
export interface PlayedUpTo {
  readonly field: number;
  /** Stages drawn; the ones before the last of them are over. */
  readonly drawn: number;
  /** Tables done in the last drawn stage. */
  readonly done?: number;
}

const player = (index: number): cup.LivePlayer => ({
  u: keyOf(`p${index + 1}`),
  n: `Player ${index + 1}`,
  a: `avatar-${String((index % 38) + 1).padStart(2, "0")}`
});

export function playedCup({ field, drawn, done = 0 }: PlayedUpTo): { readonly stages: readonly cup.Stage[]; readonly topics: readonly (cup.StageTopic | null)[] } {
  const stages = cup.plan(field);
  let people = Array.from({ length: field }, (_, index) => player(index));
  const topics = stages.map((stage, index) => {
    if (index >= drawn) return null;
    const over = index < drawn - 1 ? stage.tables : done;
    const topic = stageTopic(stage, people, over);
    people = goingOn(topic, stage);
    return over === stage.tables ? decided(topic, stage, people) : topic;
  });
  return { stages, topics };
}

/** Everyone is dealt round the tables in turn; a bot takes a seat nobody has. */
function stageTopic(stage: cup.Stage, players: readonly cup.LivePlayer[], done: number): cup.StageTopic {
  const tables = Array.from({ length: stage.tables }, (_, at): cup.LiveTable => {
    const over = at < done;
    const seat = (index: number): cup.LiveSeat => {
      const p = at + index * stage.tables;
      if (p >= players.length) return { p: null, pts: 20 };
      return { p, pts: 90 - index * 15, ...(over ? { pl: index + 1, ...fateOf(stage, index) } : {}) };
    };
    return { no: at + 1, st: over ? "done" : "play", r: over ? stage.rounds : 3, w: 0, s: [seat(0), seat(1), seat(2), seat(3)] };
  });
  return { cupId: "cup-2026-W53", stage: stage.index, players, tables };
}

function fateOf(stage: cup.Stage, index: number): { f?: cup.Fate } {
  if (stage.rule === "final") return {};
  const through = stage.rule === "top2" ? 2 : 1;
  return { f: index < through ? "through" : stage.rule === "heats" && index === 1 ? "race" : "out" };
}

/** A stage that is over tells everyone's fate: no one is in the race any more. */
function decided(topic: cup.StageTopic, stage: cup.Stage, through: readonly cup.LivePlayer[]): cup.StageTopic {
  if (stage.rule === "final") return topic;
  const fate = (seat: cup.LiveSeat): cup.LiveSeat =>
    seat.p === null ? seat : { ...seat, f: through.includes(topic.players[seat.p]!) ? "through" : "out" };
  return { ...topic, tables: topic.tables.map((table) => ({ ...table, s: [fate(table.s[0]), fate(table.s[1]), fate(table.s[2]), fate(table.s[3])] })) };
}

/** The winners first, then the seconds: as many as the next stage seats. */
function goingOn(topic: cup.StageTopic, stage: cup.Stage): cup.LivePlayer[] {
  const places = [0, 1].flatMap((seat) => topic.tables.map((table) => table.s[seat as cup.SeatNo].p));
  const count = stage.rule === "heats" ? stage.tables + stage.lucky : stage.rule === "top2" ? stage.players / 2 : stage.tables;
  return places.flatMap((p) => (p === null ? [] : [topic.players[p]!])).slice(0, count);
}

/**
 * The same cup as the frames the server sends for it: the summary, with
 * whatever `summary` it is given for the cup itself, and every stage.
 */
export function playedFrames(upTo: PlayedUpTo, summary: cup.SummaryTopic["cup"], cupId = summary.id): { type: string; topic: string; v: number; now: number; data: unknown }[] {
  const { stages, topics } = playedCup(upTo);
  const rows = stages.map((stage, index): cup.SummaryStage => {
    const done = topics[index]?.tables.filter((table) => table.st === "done").length ?? 0;
    const state = topics[index] === null ? "pending" : done === stage.tables ? "complete" : "running";
    return { ...stage, state, startsAt: null, tablesDone: done };
  });
  const played: cup.PlayedCup = {
    cupId,
    state: rows.every((row) => row.state === "complete") ? "finished" : "running",
    stages: rows,
    current: rows.find((row) => row.state === "running")?.index ?? null,
    stillIn: 0
  };
  const frame = (topic: string, data: unknown) => ({ type: "CUP_SNAPSHOT", topic, v: 1, now: summary.startsAt, data });
  return [frame("summary", { cup: summary, last: null, played }), frame("race", null), ...topics.map((topic, index) => frame(`stage:${index}`, topic === null ? null : { ...topic, cupId }))];
}
