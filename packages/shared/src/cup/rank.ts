/**
 * Who finished where at a table, and who goes on to the next stage.
 *
 * One chain decides every order, at a table and in the runners-up race:
 *   1. more points;
 *   2. more exactly made bids in the match;
 *   3. more points in the last played round;
 *   4. the tie key drawn from the cup seed, smallest first.
 *
 * A bot plays for points like anyone else, so it is listed where its score
 * puts it. It holds no place: places count people only. The table winner is the
 * best person, the runner-up the second person, and a bot never advances.
 */
import type { FillerSeat, UserSeat } from "./draw.js";
import type { TieKey } from "./seed.js";

export interface Score {
  readonly points: number;
  /** Bids made exactly, over the whole match. */
  readonly exactBids: number;
  /** Points in the last round the table played. */
  readonly lastRoundPoints: number;
}

export interface UserResult extends UserSeat, Score {
  /** `tieKey(seed, stage, tableNo, publicKey)` for the table this seat is at. */
  readonly tieKey: TieKey;
}

export interface FillerResult extends FillerSeat, Score {}

export type SeatResult = UserResult | FillerResult;

/** A person with the place among the people of the table, from 1. */
export type RankedUser = UserResult & { readonly place: number };

export type RankedSeat = RankedUser | FillerResult;

export interface TableResult {
  readonly tableNo: number;
  readonly seats: readonly SeatResult[];
}

/** The second person of a heats table, as an entry of the runners-up race. */
export type RunnerUp = RankedUser & { readonly tableNo: number };

/** Where a person finished in a stage: "3rd at table 39 in the heats". */
export interface Standing {
  readonly userId: string;
  /** Index of the stage, from 0. */
  readonly stage: number;
  readonly tableNo: number;
  /** Place among the people of the table, from 1. */
  readonly place: number;
}

/** What `advancers` reads of a stage: an `AdvancingStage` of the plan is one. */
export type AdvanceRule =
  | { readonly index: number; readonly rule: "heats"; readonly lucky: number }
  | { readonly index: number; readonly rule: "top2" | "win" };

export type Advancer = Standing;
export type Eliminated = Standing;

export interface StageOutcome {
  readonly advancers: readonly Advancer[];
  readonly eliminated: readonly Eliminated[];
}

/**
 * The seats of one table, best first. In the final the places are the prize
 * places; a bot there leaves the last place unpaid.
 */
export function rankTable(seats: readonly SeatResult[]): RankedSeat[] {
  let place = 0;
  return [...seats]
    .sort(compareSeats)
    .map((seat) => (seat.kind === "user" ? { ...seat, place: (place += 1) } : seat));
}

/** The runners-up of the heats tables, best first. The first `lucky` advance. */
export function runnersUpRace(tables: readonly TableResult[]): RunnerUp[] {
  return tables
    .flatMap((table) => {
      const second = peopleOf(table)[1];
      return second ? [{ ...second, tableNo: table.tableNo }] : [];
    })
    .sort((a, b) => compareScores(a, b) || compareTieKeys(a, b));
}

/** Every person of a finished stage: through or out, by table and place. */
export function advancers(stage: AdvanceRule, tables: readonly TableResult[]): StageOutcome {
  const fromEachTable = stage.rule === "top2" ? 2 : 1;
  const lucky = new Set(
    stage.rule === "heats" ? runnersUpRace(tables).slice(0, stage.lucky).map((runnerUp) => runnerUp.userId) : []
  );
  const isThrough = (standing: Standing): boolean =>
    standing.place <= fromEachTable || lucky.has(standing.userId);
  const standings = tables
    .flatMap((table) =>
      peopleOf(table).map(({ userId, place }) => ({ userId, stage: stage.index, tableNo: table.tableNo, place }))
    )
    .sort((a, b) => a.tableNo - b.tableNo || a.place - b.place);
  return {
    advancers: standings.filter(isThrough),
    eliminated: standings.filter((standing) => !isThrough(standing))
  };
}

function peopleOf(table: TableResult): RankedUser[] {
  return rankTable(table.seats).filter((seat) => seat.kind === "user");
}

function compareSeats(a: SeatResult, b: SeatResult): number {
  return compareScores(a, b) || compareLots(a, b);
}

/** Steps 1 to 3. Negative when `a` is better. */
function compareScores(a: Score, b: Score): number {
  return b.points - a.points || b.exactBids - a.exactBids || b.lastRoundPoints - a.lastRoundPoints;
}

/** Step 4 at a table. A bot has no tie key: it goes behind a person, bots by seat. */
function compareLots(a: SeatResult, b: SeatResult): number {
  if (a.kind === "user" && b.kind === "user") {
    return compareTieKeys(a, b);
  }
  if (a.kind === "filler" && b.kind === "filler") {
    return a.seat - b.seat;
  }
  return a.kind === "user" ? -1 : 1;
}

function compareTieKeys(a: UserResult, b: UserResult): number {
  return a.tieKey < b.tieKey ? -1 : 1;
}
