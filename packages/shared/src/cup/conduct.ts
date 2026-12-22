/**
 * What the cup's conductor writes at each step of a cup that is played: at its
 * start, when a table's match is over and when a stage is over, and what must
 * hold of the rows afterwards. Pure: rows in, what to write out. The server
 * reads, asks here, and writes what it is told inside one transaction.
 */
import { CUP_CONFIG } from "./config.js";
import { draw, type KeyedPlayer, type SeatNo, type Table } from "./draw.js";
import type { CancelReason } from "./lifecycle.js";
import { plan, type Stage, type StageRule } from "./plan.js";
import { advancers, rankTable, type AdvanceRule, type RankedSeat, type SeatResult, type Standing, type TableResult } from "./rank.js";
import { tieKey, type MasterSeed } from "./seed.js";

/** A stage as the cup keeps it from its start on: all that a draw, a table and the end of the stage read of it. */
export interface StageRow {
  /** Position on the path, from 0. */
  readonly index: number;
  readonly rule: StageRule;
  /** People entering the stage. */
  readonly players: number;
  readonly tables: number;
  /** Runners-up who advance besides the table winners; 0 outside the heats. */
  readonly lucky: number;
  /** Rounds every table of the stage plays. */
  readonly rounds: number;
}

/** The tables of one stage as they were drawn, and the instant play starts at every one of them. */
export interface StageDraw {
  readonly stage: number;
  readonly startsAt: number;
  readonly tables: readonly Table[];
}

/** An entry that holds a place as the cup starts. */
export interface StartEntry extends KeyedPlayer {
  readonly state: "registered" | "checked_in";
  /** The account's name at this instant: the one the cup shows from here on. */
  readonly name: string;
}

export type StartDecision =
  | { readonly kind: "cancel"; readonly noShows: readonly string[]; readonly reason: CancelReason }
  | {
      readonly kind: "run";
      readonly noShows: readonly string[];
      /** The field: everyone who checked in, with the name frozen for the cup. */
      readonly players: readonly { readonly userId: string; readonly displayName: string }[];
      readonly stages: readonly StageRow[];
      readonly draw: StageDraw;
    };

interface SeatPoints {
  readonly seat: SeatNo;
  readonly points: number;
  readonly exactBids: number;
  readonly lastRoundPoints: number;
}

/** What a table's match gave one seat. A bot holds no place. */
export interface SeatScore extends SeatPoints {
  readonly place: number | null;
}

/** One seat of a finished stage, as the database keeps it, with the public key of the person in it. `userId` is `null` for a bot. */
export type SeatRow = SeatPoints & { readonly tableNo: number } & (KeyedPlayer | { readonly userId: null });

export type StageEndDecision =
  | {
      readonly kind: "advance";
      readonly stage: number;
      readonly advancers: readonly Standing[];
      readonly eliminated: readonly Standing[];
      readonly draw: StageDraw;
    }
  | {
      readonly kind: "finish";
      readonly stage: number;
      /** The finalists, champion first. */
      readonly places: readonly { readonly userId: string; readonly place: number }[];
    };

/** What the rows of a cup say once a transition has written them, counted in the database. */
export type CupCounts =
  | {
      readonly kind: "stage";
      readonly tables: number;
      /** Seats of the stage held by people, and seats held by bots. */
      readonly people: number;
      readonly bots: number;
      /** Entries in `playing`, and how many of them hold a seat of the stage. */
      readonly playing: number;
      readonly playingSeated: number;
      /** People the stage before sent on; absent for the first stage. */
      readonly advanced?: number;
    }
  | {
      readonly kind: "finished";
      readonly playing: number;
      /** The final place of every finalist. */
      readonly places: readonly number[];
    };

const SEATS = CUP_CONFIG.tableSize;
/** Most seats of a whole stage that bots may fill: fewer than one table. */
const MAX_BOTS = SEATS - 1;

export function stageRow(stage: Stage): StageRow {
  const { index, rule, players, tables, rounds } = stage;
  return { index, rule, players, tables, rounds, lucky: stage.rule === "heats" ? stage.lucky : 0 };
}

/**
 * T3, the start. Who has not checked in is a no-show whatever follows. A field
 * below the minimum cancels the cup; otherwise the path is planned for the
 * field and its first stage is drawn.
 */
export function decideStart(input: {
  readonly seed: MasterSeed;
  readonly entries: readonly StartEntry[];
  readonly now: number;
}): StartDecision {
  const { seed, entries, now } = input;
  const noShows = entries.filter((entry) => entry.state === "registered").map((entry) => entry.userId);
  const field = entries.filter((entry) => entry.state === "checked_in");
  if (field.length < CUP_CONFIG.minField) {
    return { kind: "cancel", noShows, reason: "below_min_field" };
  }
  const stages = plan(field.length).map(stageRow);
  return {
    kind: "run",
    noShows,
    players: field.map(({ userId, name }) => ({ userId, displayName: name })),
    stages,
    draw: drawAt(seed, stages[0]!, field, now)
  };
}

/** T4: what a finished match writes on the seats of its table, in seat order. */
export function seatScores(ranking: readonly RankedSeat[]): SeatScore[] {
  return ranking
    .map(({ seat, points, exactBids, lastRoundPoints, ...ranked }) => ({
      seat,
      points,
      exactBids,
      lastRoundPoints,
      place: ranked.kind === "user" ? ranked.place : null
    }))
    .sort((a, b) => a.seat - b.seat);
}

/**
 * T5 and T6: a stage whose tables are all complete. The final gives the
 * finalists their places. Any other stage sends on who `advancers` names,
 * eliminates the rest of its people, and draws the next stage for those sent on.
 */
export function decideStageEnd(input: {
  readonly seed: MasterSeed;
  readonly stage: StageRow;
  /** The stage after it; the final has none. */
  readonly next: StageRow | undefined;
  readonly seats: readonly SeatRow[];
  readonly now: number;
}): StageEndDecision {
  const { seed, stage, next, seats, now } = input;
  const tables = tableResults(seed, stage.index, seats);
  if (stage.rule === "final") {
    const places = tables
      .flatMap((table) => rankTable(table.seats))
      .flatMap((ranked) => (ranked.kind === "user" ? [{ userId: ranked.userId, place: ranked.place }] : []));
    return { kind: "finish", stage: stage.index, places };
  }
  if (next === undefined) {
    throw new Error(`Stage ${stage.index} is not the final and has no stage after it.`);
  }
  const outcome = advancers(advanceRule(stage.index, stage.rule, stage.lucky), tables);
  const through = new Set(outcome.advancers.map((advancer) => advancer.userId));
  return {
    kind: "advance",
    stage: stage.index,
    advancers: outcome.advancers,
    eliminated: outcome.eliminated,
    draw: drawAt(seed, next, seats.filter((row) => row.userId !== null).filter((player) => through.has(player.userId)), now)
  };
}

/**
 * Why the rows of a cup do not fit the stage it has just come to (`counts` of a
 * stage), or its final (`counts` of a finished cup); nothing if they fit. A cup
 * never goes on with numbers that do not match.
 */
export function invariantProblem(stage: StageRow, counts: CupCounts): string | undefined {
  if (counts.kind === "finished") {
    const expected = Array.from({ length: stage.players }, (_unused, index) => index + 1);
    if (counts.playing !== 0) {
      return `${counts.playing} entries still play in a finished cup`;
    }
    const places = [...counts.places].sort((a, b) => a - b);
    return places.join() === expected.join() ? undefined : `the finalists hold places ${places.join()}, not ${expected.join()}`;
  }
  const bots = stage.tables * SEATS - stage.players;
  const checks: readonly [boolean, string][] = [
    [counts.tables === stage.tables, `${counts.tables} tables, the stage has ${stage.tables}`],
    [counts.people === stage.players, `${counts.people} people seated, the stage has ${stage.players}`],
    [counts.bots === bots, `${counts.bots} bots seated, the stage leaves ${bots} seats`],
    [counts.bots <= MAX_BOTS && (stage.index === 0 || counts.bots === 0), `${counts.bots} bots in stage ${stage.index}`],
    [counts.playing === stage.players, `${counts.playing} entries play, the stage has ${stage.players}`],
    [counts.playingSeated === counts.playing, `${counts.playingSeated} of ${counts.playing} playing entries hold a seat of the stage`],
    [counts.advanced === undefined || counts.advanced === stage.players, `${counts.advanced} advanced, the stage has ${stage.players}`]
  ];
  return checks.find(([holds]) => !holds)?.[1];
}

/** The draw of `stage` made at `now`: its tables count down from the draw for one gap, then play. */
function drawAt(seed: MasterSeed, stage: StageRow, players: readonly KeyedPlayer[], now: number): StageDraw {
  return { stage: stage.index, startsAt: now + CUP_CONFIG.gapMs, tables: draw(seed, stage, players) };
}

function advanceRule(index: number, rule: Exclude<StageRule, "final">, lucky: number): AdvanceRule {
  return rule === "heats" ? { index, rule, lucky } : { index, rule };
}

/** The seats of a stage as `rankTable` and `advancers` take them: by table, each person with the tie key of the seat. */
function tableResults(seed: MasterSeed, stage: number, seats: readonly SeatRow[]): TableResult[] {
  const byTable = new Map<number, SeatResult[]>();
  for (const row of seats) {
    const { tableNo, seat, points, exactBids, lastRoundPoints } = row;
    const score = { seat, points, exactBids, lastRoundPoints };
    const result: SeatResult =
      row.userId === null
        ? { kind: "filler", ...score }
        : { kind: "user", userId: row.userId, ...score, tieKey: tieKey(seed, stage, tableNo, row.publicKey) };
    byTable.set(tableNo, [...(byTable.get(tableNo) ?? []), result]);
  }
  return [...byTable].map(([tableNo, results]) => ({ tableNo, seats: results }));
}
