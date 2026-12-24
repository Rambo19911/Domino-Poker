import type { Rules, Seat } from "@domino-poker/core/classic";

/**
 * The data of a Classic room (design 05, "Istabas dzīves cikls"; 07, "Nauda").
 * Each room state has its own seat type, so a state that the rules forbid
 * cannot be written down: a countdown has four ready seats and no free or
 * reserved one, a rematch has no free seat, a match has four seats each held
 * by a human or a bot, a last result has no owner's choice and nothing to
 * follow it, and only a closed room has no seats at all.
 *
 * Money lives in the seats. A `reserved` seat is a fee being debited, a
 * `taken` seat before a match is a held fee, a `human` seat in a match is a
 * banked fee. A fee whose seat is gone while its debit is still in flight is
 * `abandoned` until the debit settles, then refunded. Nothing else holds money.
 */

export type { Rules, Seat };

/** An account id, or a guest's `clientId`. */
export type PlayerId = string;

export interface Player {
  readonly id: PlayerId;
  /** `false` for a guest: free rooms only, never paid (J20). */
  readonly registered: boolean;
}

export type Seats<S> = readonly [S, S, S, S];

export interface FreeSeat {
  readonly kind: "free";
}

/** A bot the owner added (J3). Its level is always `normal`. */
export interface BotSeat {
  readonly kind: "bot";
}

/** A human whose fee is being debited (07, "Sacensības"). Never in a free room. */
export interface ReservedSeat {
  readonly kind: "reserved";
  readonly player: Player;
  readonly entryId: string;
}

/** A human whose fee is held (a paid room) or who sits for free. */
export interface TakenSeat {
  readonly kind: "taken";
  readonly player: Player;
  readonly entryId: string;
}

/** A seat in `WAITING`. */
export type OpenSeat = FreeSeat | BotSeat | ReservedSeat | TakenSeat;
/** A seat in `COUNTDOWN`: four of these are a full table. */
export type ReadySeat = BotSeat | TakenSeat;
/** A seat in `REMATCH`: everyone stayed; a fee may still be on its way. */
export type RematchSeat = BotSeat | ReservedSeat | TakenSeat;

/** A human in a match. Their fee is in the pot. A disconnected one plays by autopilot (J15). */
export interface HumanSeat {
  readonly kind: "human";
  readonly player: Player;
  readonly entryId: string;
  readonly connected: boolean;
}

/** A bot that took over from a leaver (J9). Its seat is freed when the match ends (J11), unless nothing follows that match (`LastResultSeat`). */
export interface LeaverBotSeat {
  readonly kind: "leaverBot";
}

export type MatchSeat = BotSeat | HumanSeat | LeaverBotSeat;

/** A human after a match: their fee is settled, so the seat holds no money. */
export interface SeatedSeat {
  readonly kind: "seated";
  readonly player: Player;
}

export type ResultSeat = FreeSeat | BotSeat | SeatedSeat;

/**
 * A seat in a room's last result. Nobody sits down after it, so a leaver's bot
 * keeps the seat it played, and the result can name who came where. A seat is
 * free when its person was away at the end (J15) or has gone since (J12).
 */
export type LastResultSeat = ResultSeat | LeaverBotSeat;

/**
 * What became of a match's pot (07, "Izmaksa"), seat by seat: each seat's
 * share, 0 for a seat that was paid nothing, and the coins nobody was paid
 * (J16, J17). The shares and `burned` add up to the pot.
 */
export interface MatchPayout {
  readonly shares: Seats<number>;
  readonly burned: number;
}

/** A debit still in flight whose seat is gone: refunded if it settles (K9). */
export interface Abandoned {
  readonly entryId: string;
  readonly userId: PlayerId;
}

export type CloseReason = "owner_left" | "owner_gone" | "expired" | "game_over" | "maintenance" | "admin";

export interface RoomBase {
  readonly id: string;
  /** Which game is played here. A room's life is the same in both: no step looks at it. */
  readonly rules: Rules;
  /**
   * The creator. Always registered (J20); always seated until the room closes
   * or they leave a match (J14). From then on nobody has the owner's role: the
   * match goes on, and its result is the room's last (`LastResultRoom`).
   */
  readonly owner: PlayerId;
  readonly target: number;
  /** 0 = a free room (J2). */
  readonly fee: number;
  /** How many seat takings have had an `entryId`; the next one is numbered by this. */
  readonly entries: number;
  /** How many matches have started; the current or last match is numbered by this. */
  readonly matches: number;
  readonly abandoned: readonly Abandoned[];
}

/** When the owner's 10 s grace ends, if they are disconnected (J4); otherwise `null`. */
export interface OwnerPresence {
  readonly ownerGoneAt: number | null;
}

export interface WaitingRoom extends RoomBase, OwnerPresence {
  readonly state: "WAITING";
  readonly seats: Seats<OpenSeat>;
  /** One hour after the room last came to `WAITING` (K13). */
  readonly expiresAt: number;
}

export interface CountdownRoom extends RoomBase, OwnerPresence {
  readonly state: "COUNTDOWN";
  readonly seats: Seats<ReadySeat>;
  readonly startsAt: number;
}

export interface RematchRoom extends RoomBase, OwnerPresence {
  readonly state: "REMATCH";
  readonly seats: Seats<RematchSeat>;
  readonly startsAt: number;
}

export interface PlayingRoom extends RoomBase {
  readonly state: "PLAYING";
  readonly seats: Seats<MatchSeat>;
  /** Every fee banked when the match started. A leaver's fee stays in it. */
  readonly pot: number;
}

export interface ResultRoom extends RoomBase, OwnerPresence {
  readonly state: "RESULT";
  readonly seats: Seats<ResultSeat>;
  /** The owner's 30 s to choose "Play again" or "Leave" (J13). */
  readonly decideBy: number;
  /** What the match just played paid, for the room to show; `null` after a free match. */
  readonly payout: MatchPayout | null;
}

/**
 * The result of a match its owner left (J14), shown to whoever is still
 * seated or watches; all may have left, and only bots ended the match.
 * Nobody has the owner's role, so the room has no choice to wait for
 * and nothing after it: no rematch, no new seat, no bot. It closes by itself.
 */
export interface LastResultRoom extends RoomBase {
  readonly state: "LAST_RESULT";
  readonly seats: Seats<LastResultSeat>;
  /** When the room closes: a result is shown for as long as an owner has to choose (J13). */
  readonly closesAt: number;
  /** As in `RESULT`. */
  readonly payout: MatchPayout | null;
}

export interface ClosedRoom extends RoomBase {
  readonly state: "CLOSED";
  readonly reason: CloseReason;
}

export type Room = WaitingRoom | CountdownRoom | RematchRoom | PlayingRoom | ResultRoom | LastResultRoom | ClosedRoom;
export type RoomState = Room["state"];
