/**
 * The cup's live data over the socket: four topics a `cup1` connection may
 * subscribe to, and two lists it may ask for a page of.
 *
 *   summary     the current cup, the last one that is over, and the stages of
 *               the cup that is played, with the rounds and tables it really has
 *   stage:<i>   every table of stage `i`: who sits where, points, marks. Never a hand.
 *   race        the runners-up of the heats, best first: the first `lucky + 10`
 *   me          the account's own status, entry and seat. Only to the account itself.
 *
 * One version `v` counts every change of every shared topic. A change goes out
 * as a `CUP_DELTA` from the topic's version before it (`from`) to its own (`v`),
 * at most once a second per topic. A connection that has a topic at `from` and
 * applies the delta has the topic at `v`; one that does not have `from` asks
 * again with `have` and is sent what it missed, or the topic whole.
 * `me` is small and the account's own: it is always sent whole.
 */
import { z } from "zod";

import type { PublicKey } from "../avatarCatalog.js";
import { maxIdentifierLength } from "../clientMessages.js";
import type { ListLook } from "../loadout.js";
import type { Control } from "./control.js";
import type { GonePlayer } from "./gone.js";
import type { LiveOp } from "./liveDiff.js";
import type { CupState } from "./lifecycle.js";
import type { Stage } from "./plan.js";
import type { CupStatus } from "./status.js";
import type { Four } from "./table.js";
import type { CupAccountView, CupSummary, SettledCup } from "./view.js";
import type { SeatNo } from "./draw.js";
import type { EntryState } from "./entry.js";

/** The stage topics there may be: more than any field has stages. */
export const MAX_STAGE_TOPICS = 16;

/** How many runners-up below the cut the race shows. */
export const RACE_BELOW_CUT = 10;

/** Rows of one page of the players list. */
export const PLAYERS_PAGE_SIZE = 50;

/** Cups the champions list goes back. */
export const CHAMPIONS_LIMIT = 100;

/** The longest text the players list is searched by. */
export const MAX_PLAYER_QUERY = 32;

export type SharedTopic = "summary" | "race" | `stage:${number}`;
export type LiveTopic = SharedTopic | "me";

const stageTopic = z
  .string()
  .regex(/^stage:(0|[1-9][0-9]?)$/)
  .refine((topic) => Number(topic.slice(6)) < MAX_STAGE_TOPICS)
  .transform((topic) => topic as `stage:${number}`);

export const liveTopicSchema = z.union([z.enum(["summary", "race", "me"]), stageTopic]);

const identifier = z.string().min(1).max(maxIdentifierLength);
const version = z.number().int().nonnegative();

export const liveClientMessageSchema = z.discriminatedUnion("type", [
  /**
   * The topics the connection wants from now on: it is sent these and no others.
   * `have`: the version of a topic the client already holds, so only what it
   * missed is sent. Sent again, it replaces the list.
   */
  z.strictObject({
    type: z.literal("CUP_SUBSCRIBE"),
    topics: z.array(liveTopicSchema).max(MAX_STAGE_TOPICS + 3),
    have: z.record(z.string().max(16), version).optional()
  }),
  /** A page of the players of the cup that is played, by name. `cursor`: the `next` of the page before. */
  z.strictObject({
    type: z.literal("CUP_PLAYERS"),
    requestId: identifier,
    q: z.string().max(MAX_PLAYER_QUERY).optional(),
    filter: z.enum(["all", "in", "out"]).optional(),
    cursor: identifier.optional()
  }),
  /** The champions of the cups that were paid, the latest first. */
  z.strictObject({ type: z.literal("CUP_CHAMPIONS"), requestId: identifier })
]);

export type LiveClientMessage = z.infer<typeof liveClientMessageSchema>;

export type LiveClientType = LiveClientMessage["type"];

/** Every type of message this file reads, for the one that routes them. */
export const LIVE_CLIENT_TYPES: readonly LiveClientType[] = ["CUP_SUBSCRIBE", "CUP_PLAYERS", "CUP_CHAMPIONS"];

// ---- the topics ----

/** A person as the lists show them: the account's public key, the name frozen at the cup's start, the avatar. */
export interface LivePlayer {
  readonly u: PublicKey;
  readonly n: string;
  /** As `publicAvatarKey` makes it. */
  readonly a: string;
  /** The person gave to the cup, and it is not paid yet. */
  readonly patron?: true;
}

/** What a stage of the plan says, and how far it has come. */
export type SummaryStage = Stage & {
  readonly state: "pending" | "running" | "complete";
  /** When play starts at its tables: `null` until it is drawn. */
  readonly startsAt: number | null;
  readonly tablesDone: number;
};

/** The cup whose stages and tables are shown: the current one once drawn, else the last one that was. */
export interface PlayedCup {
  readonly cupId: string;
  readonly state: CupState;
  /** The stages as the cup has them: rounds and tables are the database's, not the plan's. */
  readonly stages: readonly SummaryStage[];
  /** The stage being played; `null` before the first and after the last. */
  readonly current: number | null;
  /** People still in the cup and not yet out. */
  readonly stillIn: number;
  /**
   * Who plays best so far, the best first: by the rounds that are over, and by nothing of a round that still plays. Missing
   * while nobody has two rounds, after the cup, and from a server of the release before.
   */
  readonly best?: readonly BestPlayer[];
}

export interface BestPlayer extends LivePlayer {
  /** Points given away with a bid or a tile, on average, to a tenth. */
  readonly lost: number;
}

export interface SummaryTopic {
  /** The current cup, as `GET /cup/current` tells it. */
  readonly cup: CupSummary;
  readonly last: SettledCup | null;
  readonly played: PlayedCup | null;
}

/**
 * Where a person goes from a table that is done: `through` to the next stage,
 * `race` into the runners-up race of the heats, `out`. `null` in the final,
 * whose places are the prize places, and while the table plays.
 */
export type Fate = "through" | "race" | "out";

export type LiveSeat =
  | {
      /** Index into the stage's `players`. */
      readonly p: number;
      readonly pts: number;
      /** Place among the people of the table, once it is done. */
      readonly pl?: number;
      /** What breaks a tie in points, once the table is done: with `u` and the seed of a paid cup anyone can work the places out. */
      readonly exactBids?: number;
      readonly lastRoundPoints?: number;
      /** Once the table is done, except in the final. */
      readonly f?: Fate;
      /** The autopilot plays the seat. */
      readonly ap?: true;
      /** The account has no connection. */
      readonly off?: true;
    }
  /** A bot. */
  | { readonly p: null; readonly pts: number }
  /**
   * Someone whose account is deleted. `pl`: a place nobody else at the table holds; where two are gone,
   * which of them held which is not known. `pts` says nothing: a page of the release before takes the seat for a bot's.
   */
  | { readonly p: null; readonly pts: 0; readonly gone: true; readonly pl: number };

/** `wait`: seated, play has not started; `play`; `done`: the result is written. */
export type TableState = "wait" | "play" | "done";

/** A field that is not there is "no": a seat is a few bytes, a table about a hundred. */
export interface LiveTable {
  readonly no: number;
  readonly st: TableState;
  /** The round in play; at a table that is done, the rounds it played. */
  readonly r: number;
  /** Connections watching. */
  readonly w: number;
  readonly s: Four<LiveSeat>;
  /** The server cannot save the table: it deals nothing until it can. */
  readonly paused?: true;
}

export interface StageTopic {
  readonly cupId: string;
  readonly stage: number;
  readonly players: readonly LivePlayer[];
  /** By table number. */
  readonly tables: readonly LiveTable[];
}

export interface RaceRow extends LivePlayer {
  readonly t: number;
  readonly pts: number;
  /** The table still plays: the row may move. */
  readonly live: boolean;
}

/** A runner-up whose account is deleted. `t` and `pts` say nothing: with two gone, which table's went through is not known. */
export interface GoneRaceRow extends GonePlayer {
  readonly t: 0;
  readonly pts: 0;
  readonly live: false;
}

export interface RaceTopic {
  readonly cupId: string;
  /** The first `lucky` rows go through. */
  readonly lucky: number;
  readonly tables: number;
  readonly tablesDone: number;
  /** The heats are over: the order is the one the cup went on with. */
  readonly final: boolean;
  readonly rows: readonly (RaceRow | GoneRaceRow)[];
}

export interface MySeat {
  readonly stage: number;
  readonly tableNo: number;
  readonly seat: SeatNo;
  /** Who moves for the seat; `null` while the table is not live here. */
  readonly control: Control | null;
  /** The account's place in the runners-up race, from 1; `null` when it is not in it. */
  readonly race: number | null;
}

export interface MeTopic {
  readonly status: CupStatus;
  /** As `me` of `GET /cup/current`. */
  readonly account: CupAccountView;
  /** The account's latest seat in the current cup; `null` before the draw and outside it. */
  readonly seat: MySeat | null;
}

// ---- what a connection is sent ----

/** Each topic with what it carries. */
export type TopicData =
  | { readonly topic: "summary"; readonly data: SummaryTopic }
  | { readonly topic: "race"; readonly data: RaceTopic | null }
  /** `null` for a stage that is not drawn. */
  | { readonly topic: `stage:${number}`; readonly data: StageTopic | null }
  | { readonly topic: "me"; readonly data: MeTopic };

/** A topic whole, at version `v`. `now` is the server's clock, to count down from. */
export type LiveSnapshotMessage = { readonly type: "CUP_SNAPSHOT"; readonly v: number; readonly now: number } & TopicData;

/** Apply `ops` to the topic at `from`; it is then at `v`. */
export interface LiveDeltaMessage {
  readonly type: "CUP_DELTA";
  readonly topic: SharedTopic;
  readonly v: number;
  readonly from: number;
  readonly ops: readonly LiveOp[];
}

export interface PlayerRow extends LivePlayer {
  readonly state: Extract<EntryState, "playing" | "eliminated" | "finalist">;
  /** The latest stage the person sat in, and the table there. */
  readonly stage: number;
  readonly tableNo: number;
  /** A finalist's place, once the final is over. */
  readonly place: number | null;
}

export interface LivePlayersPage {
  readonly type: "CUP_PLAYERS_PAGE";
  readonly requestId: string;
  readonly rows: readonly PlayerRow[];
  /** The `cursor` of the next page; `null` on the last. */
  readonly next: string | null;
}

/** A paid cup, as the champions list tells it. */
export interface PaidCupRow {
  readonly cupId: string;
  readonly localStart: string;
  readonly timeZone: string;
  readonly fieldSize: number;
  /** What the champion got. */
  readonly prize: number;
}

export interface ChampionRow extends LivePlayer, PaidCupRow {
  /** What the champion wears now; missing when it could not be read. */
  readonly loadout?: ListLook | undefined;
}

/** The champion's account is deleted: the cup and its prize stay. */
export interface GoneChampionRow extends GonePlayer, PaidCupRow {}

export interface LiveChampionsList {
  readonly type: "CUP_CHAMPIONS_LIST";
  readonly requestId: string;
  readonly rows: readonly (ChampionRow | GoneChampionRow)[];
}

export const liveErrorCodes = [
  /** The message could not be read. */
  "CUP_LIVE_BAD_REQUEST",
  /** More requests than a connection may make in a second. Ask again in a moment. */
  "CUP_LIVE_RATE_LIMITED",
  /** `me` is an account's: a guest is sent the other topics it asked for. */
  "CUP_LIVE_SIGN_IN_REQUIRED",
  /** The list could not be read now. */
  "CUP_LIVE_UNAVAILABLE"
] as const;

export type LiveErrorCode = (typeof liveErrorCodes)[number];

export interface LiveErrorMessage {
  readonly type: "CUP_LIVE_ERROR";
  readonly requestId?: string;
  readonly code: LiveErrorCode;
}

export type LiveServerMessage = LiveSnapshotMessage | LiveDeltaMessage | LivePlayersPage | LiveChampionsList | LiveErrorMessage;
