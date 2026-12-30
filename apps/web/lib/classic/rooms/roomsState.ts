import type { End, Rules, Seat, Tile } from "@domino-poker/core/classic";
import { tileEquals, type RevealedTile } from "@domino-poker/core";
import { classic } from "@domino-poker/shared";

import { stillHeld } from "../../slam/strike";

/**
 * What this client holds of the open rooms of Classic Domino and All Fives
 * (design 05): the room list, the one room on the screen with its table and chat, and the requests
 * it waits on. One pure reducer over the checked `CLASSIC_*` frames of the
 * socket and the player's own actions, as the cup's `reduceTables`; the
 * screens and the timers only read it.
 *
 * - A room is on the screen when the server seats the client in it (created,
 *   sat down, or back after a reconnect), or when the client asked to see it.
 * - Leaving takes the screen back to the lobby at once. Until the server shows
 *   the room without the client, a frame that still seats the client there is
 *   late, and is dropped, so a room left never comes back by itself. If the
 *   link is lost before that, the leave is said again on the next one
 *   (`ClassicLive`), and the room comes back only if the server refuses it.
 * - Every table frame is the whole table, so nothing is rebuilt from events.
 *   The events only tell what to show of the moment: the passes, one after
 *   another from when the server sent them, and the tile just played, lit
 *   for one who saw it go down.
 * - Times are the server's; each held thing keeps the server's clock minus
 *   this device's (`offset`) as of its latest frame.
 */

export type RoomView = classic.ClassicRoomView;
/** A room's match as the server sends it: Classic's with its line, or All Fives' with the tiles in the order they were played. */
export type TableView = classic.ClassicTableView | classic.FivesTableView;
export type ChatLine = classic.ClassicChatLine;

export interface HeldTable {
  readonly view: TableView;
  readonly you: Seat | null;
  readonly offset: number;
  /** The seats that passed after the latest move, shown one after another from `from` (server clock). */
  readonly passes: { readonly seats: readonly Seat[]; readonly from: number };
  /** The end the line's latest tile went to; `null` when the client did not see it go down, and in All Fives, where the latest tile is the last one laid. */
  readonly lastEnd: End | null;
  /** When the match was seen to end (server clock); `null` while it is played. */
  readonly endedAt: number | null;
  /** The tiles that Lightning opened, by the room's seats, until the round's result lays every hand open. */
  readonly revealed: readonly RevealedTile[];
}

export interface HeldRoom {
  readonly view: RoomView;
  readonly you: Seat | null;
  readonly offset: number;
  /** The room's match, or its last one while its result is shown. */
  readonly table: HeldTable | null;
  readonly chat: readonly ChatLine[];
  /** A tile of the hand picked to choose its end. */
  readonly picked: Tile | null;
  /** The turn a move was sent for: no second move goes until the table moves on. */
  readonly moving: number | null;
  /** The player opened the match's result before its last round's pause was over. */
  readonly seenResult: boolean;
}

/** A request whose answer the screen waits for. */
export type Asked = { readonly kind: "create" } | { readonly kind: "sit"; readonly roomId: string; readonly seat: Seat };

/** A room the client left, and the match it showed then, its last one included; `null`: none. */
export interface LeftRoom {
  readonly roomId: string;
  readonly matchId: string | null;
}

/** What the screen tells: why a room it showed is gone, or why a request was refused. */
export type Notice =
  | { readonly kind: "closed"; readonly reason: classic.ClassicCloseReason; readonly at: number }
  | { readonly kind: "refused"; readonly code: classic.ClassicErrorCode; readonly at: number };

export interface RoomsState {
  /** `games`: what the server says a room may be created for; none from a server that knows Classic only. */
  readonly list: { readonly rooms: readonly classic.ClassicRoomSummary[]; readonly games: readonly Rules[]; readonly offset: number } | null;
  readonly room: HeldRoom | null;
  /** A room asked to be seen and not sent yet. */
  readonly opening: string | null;
  /** A room the client left that may still be sent with the client in it. */
  readonly left: LeftRoom | null;
  readonly asked: Asked | null;
  readonly notice: Notice | null;
}

export type RoomsAction =
  /** A checked frame, and this device's clock as it came. */
  | { readonly type: "frame"; readonly message: classic.ClassicServerMessage; readonly now: number }
  | { readonly type: "link"; readonly open: boolean }
  | { readonly type: "view"; readonly roomId: string }
  | { readonly type: "sit"; readonly roomId: string; readonly seat: Seat }
  | { readonly type: "create" }
  | { readonly type: "leave" }
  | { readonly type: "pick"; readonly tile: Tile }
  | { readonly type: "moved"; readonly turnId: number }
  | { readonly type: "seeResult" }
  | { readonly type: "dismiss" }
  /** Another account, or none: nothing held is theirs. */
  | { readonly type: "reset" };

export const EMPTY_ROOMS: RoomsState = { list: null, room: null, opening: null, left: null, asked: null, notice: null };

/** Whether the server opens rooms for the game. Every one does for Classic; one that has not named All Fives would open a Classic room in its place. */
export const opensRooms = ({ list }: RoomsState, game: Rules): boolean => game === "classic" || (list !== null && list.games.includes(game));

/** The chat lines a room keeps: as many as the server's history holds. */
export const CHAT_LINES = 30;

/** Refusals of a leave: there was no seat to leave, or the server shows the room that is kept. Neither is told. */
const LEAVE_REFUSALS: ReadonlySet<classic.ClassicErrorCode> = new Set(["not_seated", "room_not_found", "wrong_state"]);

/** Refusals of a move: the move may be sent again. */
const MOVE_REFUSALS: ReadonlySet<classic.ClassicErrorCode> = new Set(["not_your_turn", "stale_turn", "illegal_play", "not_playing"]);

export function reduceRooms(state: RoomsState, action: RoomsAction): RoomsState {
  switch (action.type) {
    case "frame":
      return onFrame(state, action.message, action.now);
    case "link":
      return action.open ? state : linkLost(state);
    case "leave":
      return { ...state, room: null, opening: null, left: seatedIn(state.room) };
    case "dismiss":
      return { ...state, notice: null };
    case "reset":
      return EMPTY_ROOMS;
    default:
      return onRequest(state, action);
  }
}

/** A lost link answers nothing asked, and the move sent may go again. */
function linkLost(state: RoomsState): RoomsState {
  return { ...state, asked: null, room: withoutMove(state.room) };
}

function withoutMove(room: HeldRoom | null): HeldRoom | null {
  return room === null ? null : { ...room, moving: null };
}

function onRequest(state: RoomsState, action: Extract<RoomsAction, { type: "view" | "sit" | "create" | "pick" | "moved" | "seeResult" }>): RoomsState {
  switch (action.type) {
    case "view":
      return { ...state, opening: action.roomId };
    case "sit":
      return { ...state, opening: action.roomId, asked: { kind: "sit", roomId: action.roomId, seat: action.seat } };
    case "create":
      return { ...state, asked: { kind: "create" } };
    default:
      return withRoom(state, (room) => onPlayer(room, action));
  }
}

function onPlayer(room: HeldRoom, action: Extract<RoomsAction, { type: "pick" | "moved" | "seeResult" }>): HeldRoom {
  switch (action.type) {
    case "pick":
      return { ...room, picked: room.picked !== null && tileEquals(room.picked, action.tile) ? null : action.tile };
    case "moved":
      return { ...room, picked: null, moving: action.turnId };
    case "seeResult":
      return { ...room, seenResult: true };
  }
}

/** The room shown, as one the client leaves, if the client holds a seat in it. */
function seatedIn(room: HeldRoom | null): LeftRoom | null {
  return room === null || room.you === null ? null : { roomId: room.view.id, matchId: room.table?.view.matchId ?? null };
}

function withRoom(state: RoomsState, change: (room: HeldRoom) => HeldRoom): RoomsState {
  return state.room === null ? state : { ...state, room: change(state.room) };
}

/** Whether the code is Classic's own, and not one of those a reaction or a gift is refused with in every game. */
const isOwnCode = (code: classic.ClassicRefusalCode): code is classic.ClassicErrorCode => (classic.classicErrorCodes as readonly string[]).includes(code);

function onFrame(state: RoomsState, message: classic.ClassicServerMessage, now: number): RoomsState {
  switch (message.type) {
    case "CLASSIC_ROOMS":
      return { ...state, list: { rooms: message.rooms, games: message.games ?? [], offset: message.serverNow - now } };
    case "CLASSIC_ROOM":
      return onRoom(state, message, now);
    case "CLASSIC_ROOM_CLOSED":
      return onClosed(state, message, now);
    case "CLASSIC_ERROR":
      return isOwnCode(message.code) ? onError(state, message.code, message.roomId, now) : state;
    // A reaction is of the moment, and no part of what the room or its table shows; a gift is shown by the room that comes after it.
    case "CLASSIC_REACTION":
    case "CLASSIC_GIFT":
      return state;
    case "CLASSIC_CHAT":
      return inRoom(state, message.roomId, (room) => ({ ...room, chat: merged(room.chat, message.messages) }));
    default:
      return inRoom(state, message.roomId, (room) => onTable(room, message, now));
  }
}

/** A change to the room on the screen, when the frame is of that room. */
function inRoom(state: RoomsState, roomId: string, change: (room: HeldRoom) => HeldRoom): RoomsState {
  return roomId === state.room?.view.id ? withRoom(state, change) : state;
}

/** The room on the screen, when it is this one. */
function shownRoom(state: RoomsState, roomId: string): HeldRoom | null {
  return state.room?.view.id === roomId ? state.room : null;
}

/** The room asked to be seen, once this room's answer has come. */
function openingAfter(opening: string | null, roomId: string): string | null {
  return opening === roomId ? null : opening;
}

function onRoom(state: RoomsState, message: Extract<classic.ClassicServerMessage, { type: "CLASSIC_ROOM" }>, now: number): RoomsState {
  const { room: view, you } = message;
  if (view.id === state.left?.roomId) {
    return leftRoomShown(state, you);
  }
  const shown = shownRoom(state, view.id);
  if (you === null && shown === null && state.opening !== view.id) {
    return state;
  }
  const held: HeldRoom = shown === null ? freshRoom(view, you, message.serverNow - now) : { ...shown, view, you, offset: message.serverNow - now };
  return {
    ...state,
    room: view.state === "WAITING" ? { ...held, table: null } : held,
    opening: openingAfter(state.opening, view.id),
    asked: you === null ? state.asked : null
  };
}

/** The room left: a view that still seats the client is late; one without the client is the leave done. */
function leftRoomShown(state: RoomsState, you: Seat | null): RoomsState {
  return you === null ? { ...state, left: null } : state;
}

function freshRoom(view: RoomView, you: Seat | null, offset: number): HeldRoom {
  return { view, you, offset, table: null, chat: [], picked: null, moving: null, seenResult: false };
}

/** A room whose last game is over tells nothing more: its result said who won and when the room closes. */
function onClosed(state: RoomsState, { roomId, reason, gameOver }: Extract<classic.ClassicServerMessage, { type: "CLASSIC_ROOM_CLOSED" }>, now: number): RoomsState {
  if (roomId === state.left?.roomId) {
    return { ...state, left: null };
  }
  if (roomId !== state.room?.view.id && roomId !== state.opening) {
    return state;
  }
  const room = shownRoom(state, roomId) === null ? state.room : null;
  return { ...state, room, opening: openingAfter(state.opening, roomId), asked: null, notice: gameOver === true ? null : { kind: "closed", reason, at: now } };
}

function onError(state: RoomsState, code: classic.ClassicErrorCode, roomId: string | undefined, now: number): RoomsState {
  const isOfLeft = roomId !== undefined && roomId === state.left?.roomId;
  const left = isOfLeft ? null : state.left;
  if (isOfLeft && LEAVE_REFUSALS.has(code)) return { ...state, left };
  const notice: Notice = { kind: "refused", code, at: now };
  const opening = roomId !== undefined && roomId === state.opening && state.room?.view.id !== roomId ? null : state.opening;
  return { ...state, left, opening, room: roomAfterError(state.room, code, roomId), asked: null, notice };
}

/** A refused move may be made again; a room the server does not have is not shown. */
function roomAfterError(room: HeldRoom | null, code: classic.ClassicErrorCode, roomId: string | undefined): HeldRoom | null {
  if (room === null || (code === "room_not_found" && roomId === room.view.id)) return null;
  return MOVE_REFUSALS.has(code) ? { ...room, moving: null, picked: null } : room;
}

type TableFrame = Extract<classic.ClassicServerMessage, { type: "CLASSIC_STATE" | "CLASSIC_EVENT" }>;
type LineFrame = Extract<TableFrame, { table: classic.ClassicTableView }>;
type TableEvent = classic.ClassicTableEvent | classic.FivesTableEvent;

/** Whether the frame is of a Classic table, whose tiles lie in one line. */
const hasLine = (message: TableFrame): message is LineFrame => message.table.rules !== "fives";

function onTable(room: HeldRoom, message: TableFrame, now: number): HeldRoom {
  const before = sameMatch(room.table, message.table.matchId);
  const table = tableAfter(before, message, now);
  const sameTurn = before !== null && before.view.turnId === table.view.turnId;
  return {
    ...room,
    table,
    picked: sameTurn ? room.picked : null,
    moving: sameTurn ? room.moving : null,
    seenResult: before !== null && room.seenResult
  };
}

/** The table held, when it is of this match. */
function sameMatch(table: HeldTable | null, matchId: string): HeldTable | null {
  return table?.view.matchId === matchId ? table : null;
}

function tableAfter(before: HeldTable | null, message: TableFrame, now: number): HeldTable {
  const { table: view, you, serverNow } = message;
  const events = message.type === "CLASSIC_EVENT" ? message.events : [];
  return {
    view,
    you,
    offset: serverNow - now,
    passes: passesAfter(before, events, serverNow),
    lastEnd: hasLine(message) ? lastEndAfter(before, message) : null,
    endedAt: endedAtAfter(before, view, serverNow),
    revealed: revealedAfter(before, view)
  };
}

function revealedAfter(before: HeldTable | null, { phase, round }: TableView): readonly RevealedTile[] {
  if (phase.kind === "playing") return phase.revealed ?? [];
  return before?.view.round === round ? stillHeld(before.revealed, phase.result.hands) : [];
}

/** A frame with no events keeps the passes being shown; a move starts them anew. */
function passesAfter(before: HeldTable | null, events: readonly TableEvent[], serverNow: number): HeldTable["passes"] {
  return events.length === 0 && before !== null ? before.passes : { seats: passesOf(events), from: serverNow };
}

function endedAtAfter(before: HeldTable | null, view: TableView, serverNow: number): number | null {
  return view.phase.kind !== "matchOver" ? null : (before?.endedAt ?? serverNow);
}

function passesOf(events: readonly TableEvent[]): Seat[] {
  return events.flatMap((event) => (event.type === "PASSED" ? [event.seat] : []));
}

/** How many tiles lie on the table: the round's line while it is played, and as it was left once it is over. */
function tilesOn({ phase }: TableView): number {
  const table = phase.kind === "playing" ? phase : phase.result;
  return "laid" in table ? table.laid.length : table.line.tiles.length;
}

/** The end of the tile just played; with none played, the one held while the same line lies there. */
function lastEndAfter(before: HeldTable | null, message: LineFrame): End | null {
  const { table: view } = message;
  const events = message.type === "CLASSIC_EVENT" ? message.events : [];
  const played = events.flatMap((event) => (event.type === "PLAYED" ? [event.end] : [])).at(-1);
  if (played !== undefined) {
    return played;
  }
  const sameLine = before !== null && before.view.round === view.round && tilesOn(before.view) === tilesOn(view);
  return sameLine ? before.lastEnd : null;
}

function merged(held: readonly ChatLine[], lines: readonly ChatLine[]): readonly ChatLine[] {
  const known = new Set(held.map((line) => line.id));
  const all = [...held, ...lines.filter((line) => !known.has(line.id))];
  return all.sort((a, b) => a.at - b.at).slice(-CHAT_LINES);
}
