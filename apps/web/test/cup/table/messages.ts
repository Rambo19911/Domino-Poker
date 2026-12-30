import { cup } from "@domino-poker/shared";
import { keyOf } from "../../publicKey";

/**
 * Cup table messages for tests, each one checked by the protocol's own schema,
 * so a fixture can never be a message the server could not send.
 */
export const KEY: cup.TableKey = { cupId: "cup-2026-W51", stage: 0, tableNo: 3 };
export const NEXT_KEY: cup.TableKey = { cupId: "cup-2026-W51", stage: 1, tableNo: 1 };
export const OTHER_KEY: cup.TableKey = { cupId: "cup-2026-W51", stage: 0, tableNo: 7 };

export const ME = keyOf("u-marta");

type Seat = cup.SeatTableMessage["view"]["seats"][number];
type Game = cup.SeatTableMessage["view"]["game"];
type Moment = cup.SeatTableMessage["view"]["moment"];

export function seatsOf(overrides: Partial<Record<0 | 1 | 2 | 3, Partial<Seat>>> = {}): readonly [Seat, Seat, Seat, Seat] {
  const base: [Seat, Seat, Seat, Seat] = [
    { kind: "user", seat: 0, bid: -1, tricksWon: 0, points: 0, handCount: 7, publicKey: ME, displayName: "Marta", avatar: "custom:u-marta:1734567", control: "player", presence: "online" },
    { kind: "filler", seat: 1, bid: -1, tricksWon: 0, points: 0, handCount: 7 },
    { kind: "user", seat: 2, bid: -1, tricksWon: 0, points: 0, handCount: 7, publicKey: keyOf("u-aleks"), displayName: "Aleks77", avatar: "avatar-07", control: "player", presence: "online" },
    { kind: "user", seat: 3, bid: -1, tricksWon: 0, points: 0, handCount: 7, publicKey: keyOf("u-cids"), displayName: "Cids", avatar: "avatar-12", control: "player", presence: "offline" }
  ];
  return base.map((seat, index) => ({ ...seat, ...overrides[index as 0 | 1 | 2 | 3] }) as Seat) as unknown as readonly [Seat, Seat, Seat, Seat];
}

export function gameOf(overrides: Partial<Game> = {}): Game {
  return {
    phase: "bidding",
    currentRound: 1,
    totalRounds: 7,
    dealerIndex: 3,
    currentPlayerIndex: 0,
    trickLeaderIndex: 0,
    isTrumpLead: false,
    isAceLead: false,
    currentTrick: [],
    completedTricks: [],
    trickWinners: [],
    trickValidations: [],
    eventSeq: 1,
    ...overrides
  };
}

export const HAND = [
  { side1: 6, side2: 6 },
  { side1: 5, side2: 3 },
  { side1: 4, side2: 1 },
  { side1: 2, side2: 0 },
  { side1: 3, side2: 3 },
  { side1: 6, side2: 1 },
  { side1: 0, side2: 0 }
] as const;

export interface SeatFrameInput {
  readonly key?: cup.TableKey;
  readonly v?: number;
  readonly serverNow?: number;
  readonly moment?: Moment;
  readonly game?: Partial<Game>;
  readonly seats?: readonly [Seat, Seat, Seat, Seat];
  readonly result?: cup.TableResultView;
  readonly recovered?: { readonly round: number };
  readonly paused?: true;
  readonly events?: cup.TableEvent[];
  readonly hand?: readonly { readonly side1: number; readonly side2: number }[];
  readonly seat?: 0 | 1 | 2 | 3;
  /** What else only the seat itself is told. */
  readonly you?: Partial<cup.SeatTableMessage["view"]["you"]>;
}

function viewOf(input: SeatFrameInput) {
  return {
    ...(input.key ?? KEY),
    moment: input.moment ?? { kind: "play" },
    ...(input.recovered !== undefined ? { recovered: input.recovered } : {}),
    ...(input.paused === true ? { paused: true } : {}),
    seats: input.seats ?? seatsOf(),
    game: gameOf(input.game)
  };
}

export function seatFrame(input: SeatFrameInput = {}): cup.SeatTableMessage {
  const message = {
    type: "CUP_TABLE",
    v: input.v ?? 10,
    serverNow: input.serverNow ?? 1_000_000,
    events: input.events ?? [],
    ...(input.result !== undefined ? { result: input.result } : {}),
    view: { ...viewOf(input), you: { ...input.you, seat: input.seat ?? 0, hand: input.hand ?? HAND } }
  };
  return checked(message) as cup.SeatTableMessage;
}

export function publicFrame(input: SeatFrameInput = {}): cup.PublicTableMessage {
  const message = {
    type: "CUP_TABLE_PUBLIC",
    v: input.v ?? 10,
    serverNow: input.serverNow ?? 1_000_000,
    events: input.events ?? [],
    ...(input.result !== undefined ? { result: input.result } : {}),
    view: viewOf({ key: OTHER_KEY, ...input })
  };
  return checked(message) as cup.PublicTableMessage;
}

/** Marta first, then Cids, Aleks77; the bot between them on points and holding no place. */
export const RESULT: cup.TableResultView = {
  ranking: [
    { kind: "user", seat: 0, points: 140, exactBids: 4, lastRoundPoints: 20, publicKey: ME, place: 1 },
    { kind: "filler", seat: 1, points: 120, exactBids: 3, lastRoundPoints: 10 },
    { kind: "user", seat: 3, points: 90, exactBids: 2, lastRoundPoints: 0, publicKey: keyOf("u-cids"), place: 2 },
    { kind: "user", seat: 2, points: 40, exactBids: 1, lastRoundPoints: 5, publicKey: keyOf("u-aleks"), place: 3 }
  ]
};

export function closedFrame(key: cup.TableKey = KEY, v = 11): cup.TableServerMessage {
  return checked({ type: "CUP_TABLE_CLOSED", ...key, v });
}

export function watchEndedFrame(key: cup.TableKey = OTHER_KEY): cup.TableServerMessage {
  return checked({ type: "CUP_TABLE_WATCH_ENDED", ...key, reason: "seated" });
}

export function reply(requestId: string, code?: string): cup.TableServerMessage {
  return checked(code === undefined ? { type: "CUP_TABLE_REPLY", requestId, ok: true } : { type: "CUP_TABLE_REPLY", requestId, ok: false, code });
}

export function chatLine(id: string, at: number, text: string, key: cup.TableKey = KEY, author?: cup.TableChatAuthor): cup.TableServerMessage {
  return checked({
    type: "CUP_TABLE_CHAT_MESSAGE",
    ...key,
    message: { id, at, text, author: author ?? { role: "spectator", publicKey: keyOf("u-fan"), name: "Fan" } }
  });
}

export function chatHistory(lines: readonly { id: string; at: number; text: string }[], key: cup.TableKey = KEY): cup.TableServerMessage {
  return checked({
    type: "CUP_TABLE_CHAT_HISTORY",
    ...key,
    messages: lines.map((line) => ({ ...line, author: { role: "seat", publicKey: ME, name: "Marta", seat: 0 } }))
  });
}

function checked(message: unknown): cup.TableServerMessage {
  return cup.tableServerMessageSchema.parse(message);
}
