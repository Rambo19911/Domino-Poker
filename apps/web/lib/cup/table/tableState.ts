import { cupTableChatErrorCodes, cupTableErrorCodes, cupTableWatchErrorCodes } from "@domino-poker/shared";
import type { cup, CupTableChatErrorCode, CupTableErrorCode, CupTableWatchErrorCode } from "@domino-poker/shared";

import type { EyeRefusal } from "../../eye/refusal";
import type { LinkState } from "../../live/sharedConnection";

/**
 * What this client holds of the cup's tables: the account's own table as its
 * seat sees it, the table it watches, which of them the screen shows, and the
 * requests it waits on. One pure reducer over the checked frames of the socket
 * and the player's own actions; the screen and the timers only read it.
 *
 * - Every table message is the whole table under a version that only grows, so
 *   a message below the one held is stale and dropped, and one at the same
 *   version only says the table is still here. A table opened
 *   again after a restart starts its versions above all it sent before, so a
 *   close of the old one never closes the new one.
 * - A closed table keeps what it showed: the last table of a stage is sent its
 *   result and its close within a few milliseconds, and the result must stay.
 * - The account's own table opens by itself when it comes and is not over;
 *   once the player has left it, it does not come back by itself.
 * - A result on the screen keeps it: when the next table comes during it (the
 *   last table of a stage draws the next stage at once), the result stays
 *   until the player leaves it, and then the next table shows.
 */
export type TableMessage = cup.SeatTableMessage | cup.PublicTableMessage;
type Seat = TableMessage["view"]["seats"][number];

export interface HeldTable<M extends TableMessage = TableMessage> {
  readonly message: M;
  /** The server's clock minus this device's, as of the latest message. */
  readonly offset: number;
  /** This device's clock when the result was first seen; null before. */
  readonly resultAt: number | null;
  /** This device's clock when the table said it is no longer played here; null while it is. */
  readonly closedAt: number | null;
  /** This device's clock when the socket came back and the table had not been sent again yet; null otherwise. */
  readonly relinkedAt: number | null;
  /** The table's chat, oldest first. */
  readonly chat: readonly cup.TableChatMessage[];
}

export interface Watch {
  readonly key: cup.TableKey;
  /** Null until the table's first message comes. */
  readonly table: HeldTable<cup.PublicTableMessage> | null;
}

export type RequestKind = "turn" | "eye" | "resume" | "watch" | "chat";

/** Why the screen went back to the arena, or what the arena should be told. */
export type TableNotice =
  | { readonly kind: "watchRefused"; readonly code: CupTableWatchErrorCode }
  /** The account was seated at a table that has just opened. */
  | { readonly kind: "watchEnded" }
  /** The watched table is no longer played: its stage is over. */
  | { readonly kind: "watchClosed" };

export interface TableState {
  readonly seat: HeldTable<cup.SeatTableMessage> | null;
  /** The account's table before `seat`, while its result is still on the screen. */
  readonly ended: HeldTable<cup.SeatTableMessage> | null;
  readonly watch: Watch | null;
  /** The table the screen shows; null: the screen shows the lobby. */
  readonly shown: "seat" | "watch" | null;
  /** What each request waiting for an answer was. */
  readonly requests: Readonly<Record<string, RequestKind>>;
  /** The turn a bid or move was sent for: no second one goes until the table moves on. */
  readonly moving: string | null;
  /** The line being written in the chat. */
  readonly draft: string;
  /** The line sent and not yet answered. */
  readonly sending: { readonly requestId: string; readonly text: string } | null;
  readonly chatProblem: { readonly code: CupTableChatErrorCode | "offline"; readonly at: number } | null;
  readonly turnProblem: { readonly code: CupTableErrorCode | "offline"; readonly at: number } | null;
  /** Why the last press on a back with Crystal Eye opened nothing. */
  readonly eyeRefusal: EyeRefusal | null;
  readonly notice: { readonly notice: TableNotice; readonly at: number } | null;
}

export type TableAction =
  /** A checked frame of a cup table, and this device's clock as it came. */
  | { readonly type: "frame"; readonly message: cup.TableServerMessage; readonly now: number }
  /** The player goes to their own table. */
  | { readonly type: "open" }
  /** The player goes back to the arena, or is taken back. */
  | { readonly type: "leave" }
  /** A request to watch this table was sent. */
  | { readonly type: "watch"; readonly key: cup.TableKey; readonly requestId: string }
  | { readonly type: "sent"; readonly requestId: string; readonly kind: "turn"; readonly turnId: string }
  | { readonly type: "sent"; readonly requestId: string; readonly kind: "resume" | "eye" }
  /** A request could not go: the socket is not open. */
  | { readonly type: "unsent"; readonly kind: "turn" | "chat"; readonly now: number }
  | { readonly type: "chatSent"; readonly requestId: string; readonly text: string }
  | { readonly type: "draft"; readonly text: string }
  | { readonly type: "link"; readonly link: LinkState; readonly now: number }
  /** Another account, or none: nothing held is theirs. */
  | { readonly type: "reset" };

export const EMPTY_TABLES: TableState = {
  seat: null,
  ended: null,
  watch: null,
  shown: null,
  requests: {},
  moving: null,
  draft: "",
  sending: null,
  chatProblem: null,
  turnProblem: null,
  eyeRefusal: null,
  notice: null
};

/** Lines of a table's chat kept: a few screens of the panel. */
const CHAT_KEPT = 60;

export function tableName(key: cup.TableKey): string {
  return `${key.cupId}/${key.stage}/${key.tableNo}`;
}

export function sameTable(a: cup.TableKey, b: cup.TableKey): boolean {
  return a.cupId === b.cupId && a.stage === b.stage && a.tableNo === b.tableNo;
}

export function reduceTables(state: TableState, action: TableAction): TableState {
  switch (action.type) {
    case "frame":
      return onFrame(state, action.message, action.now);
    case "open":
      return state.seat === null ? state : { ...state, shown: "seat" };
    case "leave":
      return leave(state);
    case "watch":
      return {
        ...state,
        shown: "watch",
        watch: state.watch !== null && sameTable(state.watch.key, action.key) ? state.watch : { key: action.key, table: null },
        requests: { ...state.requests, [action.requestId]: "watch" }
      };
    case "sent":
      return {
        ...state,
        requests: { ...state.requests, [action.requestId]: action.kind },
        moving: action.kind === "turn" ? action.turnId : state.moving
      };
    case "unsent":
      return action.kind === "turn"
        ? { ...state, moving: null, turnProblem: { code: "offline", at: action.now } }
        : { ...state, sending: null, chatProblem: { code: "offline", at: action.now } };
    case "chatSent":
      return {
        ...state,
        sending: { requestId: action.requestId, text: action.text },
        chatProblem: null,
        requests: { ...state.requests, [action.requestId]: "chat" }
      };
    case "draft":
      return { ...state, draft: action.text };
    case "link":
      return onLink(state, action.link, action.now);
    case "reset":
      return EMPTY_TABLES;
  }
}

/**
 * A result is on the screen and the account's next table has already come and
 * is not over: leaving the result goes to that table, not to the arena. The
 * result's button says so (decision 32).
 */
export function nextTableWaits(state: TableState): boolean {
  return state.shown === "seat" && state.ended !== null && state.seat !== null && state.seat.message.result === undefined;
}

/** The next table is played already, behind the result: nothing may hold the player up any more. */
export function nextTablePlays(state: TableState): boolean {
  return nextTableWaits(state) && state.seat?.message.view.moment.kind !== "countdown";
}

function leave(state: TableState): TableState {
  if (state.shown === "seat" && state.ended !== null) {
    return { ...state, ended: null, shown: nextTableWaits(state) ? "seat" : null };
  }
  return { ...state, shown: null, watch: state.shown === "watch" ? null : state.watch };
}

function onLink(state: TableState, link: LinkState, now: number): TableState {
  if (link !== "open") {
    // An answer on a socket that is gone never comes.
    return { ...state, requests: {}, moving: null, sending: null };
  }
  // A closed table's own close says when it went; this mark is read only while it is open.
  const relink = <M extends TableMessage>(held: HeldTable<M> | null): HeldTable<M> | null => (held === null ? held : { ...held, relinkedAt: now });
  return {
    ...state,
    seat: relink(state.seat),
    watch: state.watch === null ? null : { ...state.watch, table: relink(state.watch.table) }
  };
}

function onFrame(state: TableState, message: cup.TableServerMessage, now: number): TableState {
  switch (message.type) {
    case "CUP_TABLE":
      return onSeatTable(state, message, now);
    case "CUP_TABLE_PUBLIC":
      return onPublicTable(state, message, now);
    case "CUP_TABLE_CLOSED":
      return onClosed(state, message, now);
    case "CUP_TABLE_WATCH_ENDED":
      if (state.watch === null || !sameTable(state.watch.key, message)) return state;
      return { ...state, watch: null, shown: state.shown === "watch" ? null : state.shown, notice: { notice: { kind: "watchEnded" }, at: now } };
    case "CUP_TABLE_CHAT_MESSAGE":
      return withChat(state, message, [message.message]);
    case "CUP_TABLE_CHAT_HISTORY":
      return withChat(state, message, message.messages);
    case "CUP_TABLE_REPLY":
      return onReply(state, message, now);
    // A reaction is of the moment, and no part of what the table shows.
    case "CUP_TABLE_REACTION":
      return state;
    case "CUP_TABLE_GIFT":
      return withGift(state, message);
  }
}

function onSeatTable(state: TableState, message: cup.SeatTableMessage, now: number): TableState {
  const held = state.seat;
  const name = tableName(message.view);
  if (held !== null && tableName(held.message.view) === name) {
    if (message.v === held.message.v) return { ...state, seat: sentAgain(held, message, now) };
    if (message.v < held.message.v) return state;
    return {
      ...state,
      seat: next(held, message, now),
      moving: message.view.game.turnId === state.moving ? state.moving : null
    };
  }
  if (state.shown === "seat" && held !== null && held.message.result !== undefined) {
    return { ...state, seat: first(message, now), ended: held, moving: null };
  }
  return {
    ...state,
    seat: first(message, now),
    moving: null,
    shown: message.result === undefined ? "seat" : state.shown
  };
}

function onPublicTable(state: TableState, message: cup.PublicTableMessage, now: number): TableState {
  const watch = state.watch;
  if (watch === null || !sameTable(watch.key, message.view)) return state;
  if (watch.table !== null && message.v === watch.table.message.v) return { ...state, watch: { ...watch, table: sentAgain(watch.table, message, now) } };
  if (watch.table !== null && message.v < watch.table.message.v) return state;
  return { ...state, watch: { ...watch, table: watch.table === null ? first(message, now) : next(watch.table, message, now) } };
}

function onClosed(state: TableState, message: Extract<cup.TableServerMessage, { type: "CUP_TABLE_CLOSED" }>, now: number): TableState {
  const seat = state.seat;
  if (seat !== null && sameTable(seat.message.view, message) && message.v > seat.message.v) {
    return { ...state, seat: { ...seat, closedAt: now }, moving: null };
  }
  const watched = state.watch?.table;
  if (state.watch === null || !sameTable(state.watch.key, message) || (watched != null && message.v <= watched.message.v)) {
    return state;
  }
  if (watched != null && watched.message.result !== undefined) {
    return { ...state, watch: { ...state.watch, table: { ...watched, closedAt: now } } };
  }
  return { ...state, watch: null, shown: state.shown === "watch" ? null : state.shown, notice: { notice: { kind: "watchClosed" }, at: now } };
}

function onReply(state: TableState, message: cup.TableReplyMessage, now: number): TableState {
  const id = message.requestId;
  const kind = id === undefined ? undefined : state.requests[id];
  if (id === undefined || kind === undefined) return state;
  const { [id]: _answered, ...requests } = state.requests;
  const answered = { ...state, requests };
  if (message.ok) {
    if (kind !== "chat" || state.sending?.requestId !== id) return answered;
    return { ...answered, sending: null, draft: state.draft === state.sending.text ? "" : state.draft };
  }
  switch (kind) {
    case "turn":
      return isTurnCode(message.code) ? { ...answered, moving: null, turnProblem: { code: message.code, at: now } } : { ...answered, moving: null };
    // The turn goes on, whatever came of it.
    case "eye":
      return { ...answered, eyeRefusal: { code: message.code } };
    case "chat":
      return isChatCode(message.code) ? { ...answered, sending: null, chatProblem: { code: message.code, at: now } } : { ...answered, sending: null };
    case "watch":
      return isWatchCode(message.code)
        ? { ...answered, watch: null, shown: state.shown === "watch" ? null : state.shown, notice: { notice: { kind: "watchRefused", code: message.code }, at: now } }
        : { ...answered, watch: null, shown: state.shown === "watch" ? null : state.shown };
    case "resume":
      return answered;
  }
}

function withChat(state: TableState, key: cup.TableKey, lines: readonly cup.TableChatMessage[]): TableState {
  return atTable(state, key, (held) => ({ ...held, chat: merged(held.chat, lines) }));
}

/** The table's next message has the gift too, but nobody knows when that comes. */
function withGift(state: TableState, { toSeat, giftId, ...key }: Extract<cup.TableServerMessage, { type: "CUP_TABLE_GIFT" }>): TableState {
  return atTable(state, key, (held) => ({
    ...held,
    message: withGifts(held.message, (seat) => (seat.seat === toSeat ? { giftId, count: (seat.gift?.count ?? 0) + 1 } : seat.gift))
  }));
}

function withGifts<M extends TableMessage>(message: M, giftOf: (seat: Seat) => Seat["gift"]): M {
  const [a, b, c, d] = message.view.seats;
  const given = (seat: Seat): Seat => ({ ...seat, gift: giftOf(seat) });
  return { ...message, view: { ...message.view, seats: [given(a), given(b), given(c), given(d)] } };
}

/** The table of that name, whichever of those held it is, with a change to it. */
function atTable(state: TableState, key: cup.TableKey, change: <M extends TableMessage>(held: HeldTable<M>) => HeldTable<M>): TableState {
  if (state.seat !== null && sameTable(state.seat.message.view, key)) return { ...state, seat: change(state.seat) };
  if (state.ended !== null && sameTable(state.ended.message.view, key)) return { ...state, ended: change(state.ended) };
  const watched = state.watch?.table;
  if (state.watch !== null && watched != null && sameTable(state.watch.key, key)) return { ...state, watch: { ...state.watch, table: change(watched) } };
  return state;
}

function merged(chat: readonly cup.TableChatMessage[], lines: readonly cup.TableChatMessage[]): readonly cup.TableChatMessage[] {
  const known = new Set(chat.map((line) => line.id));
  const fresh = lines.filter((line) => !known.has(line.id));
  if (fresh.length === 0) return chat;
  return [...chat, ...fresh].sort((a, b) => a.at - b.at).slice(-CHAT_KEPT);
}

/** The lines written after `seenAt`, the time of the last line the player saw; every line before the first look. */
export function unreadLines(chat: readonly cup.TableChatMessage[], seenAt: number | null): number {
  return seenAt === null ? chat.length : chat.filter((line) => line.at > seenAt).length;
}

function first<M extends TableMessage>(message: M, now: number): HeldTable<M> {
  return {
    message,
    offset: message.serverNow - now,
    resultAt: message.result === undefined ? null : now,
    closedAt: null,
    relinkedAt: null,
    chat: []
  };
}

function next<M extends TableMessage>(held: HeldTable<M>, message: M, now: number): HeldTable<M> {
  return {
    ...held,
    message: withLooks(message, held.message),
    offset: message.serverNow - now,
    resultAt: held.resultAt ?? (message.result === undefined ? null : now),
    closedAt: null,
    relinkedAt: null
  };
}

/** A message with events leaves out what people wear (`cup/protocol`): they wear what the message before it said. */
function withLooks<M extends TableMessage>(message: M, before: TableMessage): M {
  if (message.events.length === 0) return message;
  const dressed = (index: cup.SeatNo): Seat => {
    const seat = message.view.seats[index];
    const known = before.view.seats[index];
    return seat.kind === "user" && known.kind === "user" ? { ...seat, loadout: known.loadout } : seat;
  };
  return { ...message, view: { ...message.view, seats: [dressed(0), dressed(1), dressed(2), dressed(3)] } };
}

/**
 * The same version again: the server sends a table as it is whenever a socket
 * comes back, and it is unchanged when nothing happened meanwhile. What it shows
 * stays, but for the gifts, which have no version; it is here again, on the clock it came with.
 */
function sentAgain<M extends TableMessage>(held: HeldTable<M>, message: M, now: number): HeldTable<M> {
  if (held.relinkedAt === null) return held;
  return { ...held, message: withGifts(held.message, (seat) => message.view.seats[seat.seat].gift), offset: message.serverNow - now, relinkedAt: null };
}

const isTurnCode = (code: string): code is CupTableErrorCode => (cupTableErrorCodes as readonly string[]).includes(code);
const isWatchCode = (code: string): code is CupTableWatchErrorCode => (cupTableWatchErrorCodes as readonly string[]).includes(code);
const isChatCode = (code: string): code is CupTableChatErrorCode => (cupTableChatErrorCodes as readonly string[]).includes(code);
