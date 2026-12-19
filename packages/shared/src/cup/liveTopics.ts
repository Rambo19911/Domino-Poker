/**
 * The cup's live topics from what the database and the live tables say. Pure:
 * facts in, topics out. The server reads, calls here, and sends what changed.
 *
 * A table that is done is told as its rows say. A table that plays is told
 * with its live points and marks and no place: until the match is over nobody
 * knows the order. The race orders runners-up as the cup does, as far as the
 * rows tell: points, exact bids, the last round; a live table counts by its
 * points so far, and an exact tie stays in table order, since the cup's own
 * tie key is drawn from a seed nobody may see before the cup is over.
 */
import { CUP_CONFIG } from "./config.js";
import type { StageRow } from "./conduct.js";
import type { Control, Presence } from "./control.js";
import type { SeatNo } from "./draw.js";
import type { Entry, EntryState } from "./entry.js";
import type { Cup, CupState } from "./lifecycle.js";
import {
  RACE_BELOW_CUT,
  type Fate,
  type LivePlayer,
  type LiveSeat,
  type LiveTable,
  type MeTopic,
  type MySeat,
  type PlayedCup,
  type RaceRow,
  type RaceTopic,
  type StageTopic,
  type SummaryStage,
  type SummaryTopic,
  type TableState
} from "./live.js";
import { knockoutName, type Stage } from "./plan.js";
import { cupStatus } from "./status.js";
import type { Four, TableMoment } from "./table.js";
import { cupView, type AccountInCup, type CupStanding, type FieldCounts, type OverCup } from "./view.js";

export interface StageFact extends StageRow {
  readonly state: SummaryStage["state"];
  readonly startsAt: number | null;
}

export interface TableFact {
  readonly stage: number;
  readonly tableNo: number;
  readonly state: "seated" | "running" | "complete";
  /** Rounds written: all of them once the table is complete. */
  readonly round: number;
}

/** One seat as its row holds it. `userId` is `null` for a bot. `advanced` is written when the stage ends. */
export interface SeatFact {
  readonly stage: number;
  readonly tableNo: number;
  readonly seat: SeatNo;
  readonly userId: string | null;
  readonly points: number;
  readonly exactBids: number;
  readonly lastRoundPoints: number;
  readonly place: number | null;
  readonly advanced: boolean | null;
}

/** A person of the drawn field: the name frozen at the start, the avatar key as it is now. */
export interface PlayerFact {
  readonly userId: string;
  readonly name: string;
  readonly avatar: string;
  readonly state: EntryState;
}

export interface PlayedFacts {
  readonly cupId: string;
  readonly state: CupState;
  readonly stages: readonly StageFact[];
  readonly tables: readonly TableFact[];
  readonly seats: readonly SeatFact[];
  readonly players: readonly PlayerFact[];
}

/** What a seat of a live table shows now. A bot has no control and no presence. */
export interface SeatNow {
  readonly points: number;
  readonly control: Control | null;
  readonly presence: Presence | null;
}

/** A table of the played cup that is live on this server. */
export interface TableNow {
  readonly stage: number;
  readonly tableNo: number;
  readonly moment: TableMoment["kind"];
  readonly round: number;
  readonly watchers: number;
  readonly seats: Four<SeatNow>;
}

export interface LiveFacts {
  readonly now: number;
  readonly current: Cup;
  readonly field: FieldCounts;
  readonly last: OverCup | undefined;
  /** The current cup once drawn, else the last cup that was; none before the first. */
  readonly played: PlayedFacts | undefined;
  readonly live: readonly TableNow[];
}

/** What the rows say of one account, as `GET /cup/current` reads them. */
export interface AccountFacts {
  readonly entry: Entry | undefined;
  readonly balance: number;
  readonly standing: CupStanding | undefined;
  /** In the cup that was settled last. */
  readonly last: AccountInCup | undefined;
}

export interface LiveTopics {
  readonly summary: SummaryTopic;
  /** By stage index; `null` for a stage that is not drawn. */
  readonly stages: readonly (StageTopic | null)[];
  readonly race: RaceTopic | null;
  /** Every runner-up's place in the race, from 1. */
  readonly racePlaces: ReadonlyMap<string, number>;
}

const SEATS = CUP_CONFIG.tableSize;

export function liveTopics(facts: LiveFacts): LiveTopics {
  const view = cupView({ cup: facts.current, field: facts.field, now: facts.now, last: facts.last });
  const played = facts.played === undefined ? undefined : new Played(facts.played, facts.live);
  const race = played?.race();
  return {
    summary: { cup: view.cup, last: view.last ?? null, played: played?.summary() ?? null },
    stages: played?.stageTopics() ?? [],
    race: race?.topic ?? null,
    racePlaces: new Map(race?.order.map((row, index) => [row.u, index + 1]) ?? [])
  };
}

export function meTopic(facts: LiveFacts, topics: LiveTopics, userId: string, account: AccountFacts): MeTopic {
  const view = cupView({ cup: facts.current, field: facts.field, now: facts.now, last: facts.last, account });
  const played = facts.played?.cupId === facts.current.id ? facts.played : undefined;
  const latest = played?.seats.filter((row) => row.userId === userId).sort((a, b) => b.stage - a.stage)[0];
  const seat: MySeat | null =
    latest === undefined
      ? null
      : {
          stage: latest.stage,
          tableNo: latest.tableNo,
          seat: latest.seat,
          control: nowOf(facts.live, latest)?.seats[latest.seat].control ?? null,
          race: topics.racePlaces.get(userId) ?? null
        };
  // `me` is there whenever an account is given.
  return { status: cupStatus(view), account: view.me!, seat };
}

/** The stage a row names, as the plan would have named it. */
function stageOf(row: StageRow): Stage {
  const { index, players, tables, rounds } = row;
  const shape = { index, players, tables, rounds };
  const bots = tables * SEATS - players;
  switch (row.rule) {
    case "heats":
      return { ...shape, rule: "heats", name: "heats", lucky: row.lucky, bots };
    case "final":
      return { ...shape, rule: "final", name: "final", bots };
    case "top2":
    case "win":
      return { ...shape, rule: row.rule, name: knockoutName(players) };
  }
}

const nowOf = (live: readonly TableNow[], key: { readonly stage: number; readonly tableNo: number }): TableNow | undefined =>
  live.find((table) => table.stage === key.stage && table.tableNo === key.tableNo);

interface RaceEntry extends RaceRow {
  readonly exactBids: number;
  readonly lastRoundPoints: number;
  readonly advanced: boolean | null;
}

/** One played cup, read once for every topic made of it. */
class Played {
  private readonly people: ReadonlyMap<string, PlayerFact>;

  constructor(
    private readonly facts: PlayedFacts,
    private readonly live: readonly TableNow[]
  ) {
    this.people = new Map(facts.players.map((player) => [player.userId, player]));
  }

  summary(): PlayedCup {
    const { cupId, state, stages, tables, players } = this.facts;
    return {
      cupId,
      state,
      stages: stages.map((row) => ({
        ...stageOf(row),
        state: row.state,
        startsAt: row.startsAt,
        tablesDone: tables.filter((table) => table.stage === row.index && table.state === "complete").length
      })),
      current: stages.find((row) => row.state === "running")?.index ?? null,
      stillIn: players.filter((player) => player.state === "playing").length
    };
  }

  stageTopics(): (StageTopic | null)[] {
    const last = Math.max(-1, ...this.facts.stages.map((row) => row.index));
    return Array.from({ length: last + 1 }, (_unused, index) => this.stageTopic(index));
  }

  race(): { readonly topic: RaceTopic; readonly order: readonly RaceEntry[] } | undefined {
    const heats = this.facts.stages.find((row) => row.rule === "heats");
    if (heats === undefined || heats.lucky === 0) {
      return undefined;
    }
    const final = heats.state === "complete";
    const order = this.tablesOf(heats.index)
      .flatMap((table) => this.runnerUp(table))
      .sort((a, b) => (final ? Number(b.advanced) - Number(a.advanced) : 0) || b.pts - a.pts || b.exactBids - a.exactBids || b.lastRoundPoints - a.lastRoundPoints || a.t - b.t);
    const tables = this.tablesOf(heats.index);
    return {
      order,
      topic: {
        cupId: this.facts.cupId,
        lucky: heats.lucky,
        tables: tables.length,
        tablesDone: tables.filter((table) => table.state === "complete").length,
        final,
        rows: order.slice(0, heats.lucky + RACE_BELOW_CUT).map(({ u, n, a, t, pts, live }) => ({ u, n, a, t, pts, live }))
      }
    };
  }

  private stageTopic(index: number): StageTopic | null {
    const row = this.facts.stages.find((stage) => stage.index === index);
    const tables = this.tablesOf(index);
    if (row === undefined || tables.length === 0) {
      return null;
    }
    const players: LivePlayer[] = [];
    const indexOf = new Map<string, number>();
    const playerIndex = (userId: string): number => {
      const known = indexOf.get(userId);
      if (known !== undefined) {
        return known;
      }
      indexOf.set(userId, players.length);
      players.push(this.player(userId));
      return players.length - 1;
    };
    return {
      cupId: this.facts.cupId,
      stage: index,
      players,
      tables: tables.map((table) => this.table(row, table, playerIndex))
    };
  }

  private table(stage: StageFact, table: TableFact, playerIndex: (userId: string) => number): LiveTable {
    const now = table.state === "complete" ? undefined : nowOf(this.live, table);
    const seats = this.seatsOf(table);
    const st: TableState = table.state === "complete" ? "done" : now !== undefined ? (now.moment === "countdown" ? "wait" : "play") : table.state === "seated" ? "wait" : "play";
    const s = seats.map((row): LiveSeat => {
      const shown = now?.seats[row.seat];
      const pts = shown?.points ?? row.points;
      if (row.userId === null) {
        return { p: null, pts };
      }
      const done = st === "done";
      return {
        p: playerIndex(row.userId),
        pts,
        pl: done ? row.place : null,
        f: done ? fate(stage, row) : null,
        ap: shown?.control === "autopilot",
        off: shown?.presence === "offline"
      };
    }) as unknown as Four<LiveSeat>;
    return { no: table.tableNo, st, r: now?.round ?? table.round, w: now?.watchers ?? 0, s };
  }

  /** The second person of a heats table: by its place once done, by its points so far while it plays. */
  private runnerUp(table: TableFact): RaceEntry[] {
    const now = table.state === "complete" ? undefined : nowOf(this.live, table);
    const people = this.seatsOf(table)
      .filter((row): row is SeatFact & { readonly userId: string } => row.userId !== null)
      .map((row) => ({ row, pts: now?.seats[row.seat].points ?? row.points }));
    const second =
      table.state === "complete"
        ? people.find((person) => person.row.place === 2)
        : [...people].sort((a, b) => b.pts - a.pts || a.row.seat - b.row.seat)[1];
    if (second === undefined) {
      return [];
    }
    const { row, pts } = second;
    const live = table.state !== "complete";
    return [
      {
        ...this.player(row.userId),
        t: table.tableNo,
        pts,
        live,
        exactBids: live ? 0 : row.exactBids,
        lastRoundPoints: live ? 0 : row.lastRoundPoints,
        advanced: row.advanced
      }
    ];
  }

  private tablesOf(stage: number): TableFact[] {
    return this.facts.tables.filter((table) => table.stage === stage).sort((a, b) => a.tableNo - b.tableNo);
  }

  private seatsOf(table: TableFact): SeatFact[] {
    return this.facts.seats.filter((row) => row.stage === table.stage && row.tableNo === table.tableNo).sort((a, b) => a.seat - b.seat);
  }

  private player(userId: string): LivePlayer {
    const fact = this.people.get(userId);
    return { u: userId, n: fact?.name ?? "", a: fact?.avatar ?? "" };
  }
}

/** Where a person goes from a table that is done: as the rows say once the stage is over, else as its rule and the place say. */
function fate(stage: StageFact, row: SeatFact): Fate | null {
  if (row.advanced !== null) {
    return row.advanced ? "through" : "out";
  }
  const place = row.place ?? SEATS;
  switch (stage.rule) {
    case "final":
      return null;
    case "heats":
      return place === 1 ? "through" : place === 2 && stage.lucky > 0 ? "race" : "out";
    case "top2":
      return place <= 2 ? "through" : "out";
    case "win":
      return place === 1 ? "through" : "out";
  }
}
