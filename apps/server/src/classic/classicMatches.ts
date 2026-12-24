import type { fives, Tile } from "@domino-poker/core/classic";

import type { TableRefusal } from "./classicTable.js";
import type { TableView } from "./classicTableView.js";
import type { MatchRecord, PlannedPayout } from "./ClassicStore.js";
import type { Rules, Seat, Seats } from "./room.js";
import type { MatchPlayer } from "./roomEvents.js";

/**
 * The tables, as the rooms drive them (design 02, "ClassicTable"). A room
 * starts a match, hands a leaver's seat to a bot, turns a seat's autopilot on
 * and off, cancels a match, passes on a seated person's move and their acts,
 * and asks what a viewer is shown and what a finished match's record is. The
 * table tells the room its match is over through its host.
 *
 * Every one of these is called from inside its room's queue, and the table's
 * own wake-ups go through the same queue (`TableHost.queue`): a table has one
 * writer, its room's queue, like the room itself (07, "vienīgais rakstītājs").
 */
export interface MatchStart {
  readonly roomId: string;
  readonly matchId: string;
  readonly rules: Rules;
  readonly seed: string;
  readonly target: number;
  readonly players: Seats<MatchPlayer>;
  /** The seats that play with Lightning; none if left out. */
  readonly lightningSeats?: readonly Seat[];
}

/** A person's move as their client sent it, on the turn it saw. */
export interface SeatMove {
  readonly turnId: number;
  readonly tile: Tile;
  /** All Fives has all four; a Classic line has no `up` and no `down`. */
  readonly end: fives.Arm;
}

/** What the rooms give the tables. */
export interface TableHost {
  /** Runs `task` as the room's next task. */
  queue(roomId: string, task: () => void): void;
  /** The match is over at its table: `standings[0]` is 1st (R12). */
  ended(roomId: string, matchId: string, standings: readonly Seat[]): void;
  /** That round of the room's match is over; everyone was told. */
  roundOver(roomId: string, round: number): void;
  /** Sends everyone in the room, seated or viewing, the frame for their seat; `null` for one without a seat. */
  tell(roomId: string, frameFor: (seat: Seat | null) => string): void;
}

export interface ClassicMatches {
  start(match: MatchStart): void;
  botTakesOver(matchId: string, seat: Seat): void;
  autopilot(matchId: string, seat: Seat, on: boolean): void;
  cancel(matchId: string): void;
  /** The move of the person at `seat`; why it is refused, if it is. `not_playing`: the match has no table here. */
  play(matchId: string, seat: Seat, move: SeatMove): TableRefusal | "not_playing" | undefined;
  /** The person at `seat` did something at the table (K7). */
  active(matchId: string, seat: Seat): void;
  /** The table as `seat` sees it now, or a spectator (`null`); `undefined` if the match has no table here. */
  view(matchId: string, seat: Seat | null): TableView | undefined;
  /** The finished match as its results are kept, with the prizes decided; `undefined` if it has no table here. */
  record(matchId: string, payouts: readonly PlannedPayout[]): MatchRecord | undefined;
  /** The room is gone: so is its last table. */
  forget(roomId: string): void;
}
