import type { End, Seat, Tile } from "@domino-poker/core/classic";
import { tileEquals } from "@domino-poker/core";
import type { classic } from "@domino-poker/shared";

/**
 * What this client holds of Classic Domino's open rooms (design 05): the room
 * list, the one room on the screen with its table and chat, and the requests
 * it waits on. One pure reducer over the checked `CLASSIC_*` frames of the
 * socket and the player's own actions, as the cup's `reduceTables`; the
 * screens and the timers only read it.
 *
 * - A room is on the screen when the server seats the client in it (created,
 *   sat down, or back after a reconnect), or when the client asked to see it.
 * - Leaving takes the screen back to the lobby at once. Until the server shows
 *   the room without the client, a frame that still seats the client there is
 *   late, and is dropped, so a room left never comes back by itself.
 * - Every table frame is the whole table, so nothing is rebuilt from events.
 *   The events only tell what to show of the moment: the passes, one after
 *   another from when the server sent them, and where the round's first tile
 *   lies in the line (the view does not say: a client that joins halfway
 *   puts it in the middle and keeps it there).
 * - Times are the server's; each held thing keeps the server's clock minus
 *   this device's (`offset`) as of its latest frame.
 */

export type RoomView = classic.ClassicRoomView;
export type TableView = classic.ClassicTableView;
export type ChatLine = classic.ClassicChatLine;
export type RoundKind = Extract<TableView["phase"], { kind: "roundOver" }>["result"]["kind"];

/** Where the round's line lies: its first tile's index, the tiles seen in it, and the end the last one went to. */
export interface LineTrack {
  readonly round: number;
  readonly first: number;
  readonly count: number;
  /** `null` when the client did not see the last tile go down. */
  readonly lastEnd: End | null;
}

export interface HeldTable {
  readonly view: TableView;
  readonly you: Seat | null;
  readonly offset: number;
  /** The seats that passed after the latest move, shown one after another from `from` (server clock). */
  readonly passes: { readonly seats: readonly Seat[]; readonly from: number };
  readonly line: LineTrack;
  /** How each round the client saw end ended: the gains do not say. */
  readonly endings: Readonly<Record<number, RoundKind>>;
  /** When the match was seen to end (server clock); `null` while it is played. */
  readonly endedAt: number | null;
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

/** What the screen tells: why a room it showed is gone, or why a request was refused. */
export type Notice =
  | { readonly kind: "closed"; readonly reason: classic.ClassicCloseReason; readonly at: number }
  | { readonly kind: "refused"; readonly code: classic.ClassicErrorCode; readonly at: number };

export interface RoomsState {
  readonly list: { readonly rooms: readonly classic.ClassicRoomSummary[]; readonly offset: number } | null;
  readonly room: HeldRoom | null;
  /** A room asked to be seen and not sent yet. */
  readonly opening: string | null;
  /** A room the client left that may still be sent with the client in it. */
  readonly left: string | null;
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

/** The chat lines a room keeps: as many as the server's history holds. */
export const CHAT_LINES = 30;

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

/** The room the client holds a seat in, if the room shown is one. */
function seatedIn(room: HeldRoom | null): string | null {
  return room === null || room.you === null ? null : room.view.id;
}

function withRoom(state: RoomsState, change: (room: HeldRoom) => HeldRoom): RoomsState {
  return state.room === null ? state : { ...state, room: change(state.room) };
}

function onFrame(state: RoomsState, message: classic.ClassicServerMessage, now: number): RoomsState {
  switch (message.type) {
    case "CLASSIC_ROOMS":
      return { ...state, list: { rooms: message.rooms, offset: message.serverNow - now } };
    case "CLASSIC_ROOM":
      return onRoom(state, message, now);
    case "CLASSIC_ROOM_CLOSED":
      return onClosed(state, message.roomId, message.reason, now);
    case "CLASSIC_ERROR":
      return onError(state, message.code, message.roomId, now);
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
  if (view.id === state.left) {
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

function onClosed(state: RoomsState, roomId: string, reason: classic.ClassicCloseReason, now: number): RoomsState {
  if (roomId === state.left) {
    return { ...state, left: null };
  }
  if (roomId !== state.room?.view.id && roomId !== state.opening) {
    return state;
  }
  const room = shownRoom(state, roomId) === null ? state.room : null;
  return { ...state, room, opening: openingAfter(state.opening, roomId), asked: null, notice: { kind: "closed", reason, at: now } };
}

function onError(state: RoomsState, code: classic.ClassicErrorCode, roomId: string | undefined, now: number): RoomsState {
  const notice: Notice = { kind: "refused", code, at: now };
  const left = roomId !== undefined && roomId === state.left ? null : state.left;
  const opening = roomId !== undefined && roomId === state.opening && state.room?.view.id !== roomId ? null : state.opening;
  const room = state.room !== null && MOVE_REFUSALS.has(code) ? { ...state.room, moving: null, picked: null } : state.room;
  return { ...state, left, opening, room, asked: null, notice };
}

type TableFrame = Extract<classic.ClassicServerMessage, { type: "CLASSIC_STATE" | "CLASSIC_EVENT" }>;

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
    line: lineAfter(before?.line ?? null, events, view),
    endings: endingsAfter(before?.endings ?? {}, view),
    endedAt: endedAtAfter(before, view, serverNow)
  };
}

/** A frame with no events keeps the passes being shown; a move starts them anew. */
function passesAfter(before: HeldTable | null, events: readonly classic.ClassicTableEvent[], serverNow: number): HeldTable["passes"] {
  return events.length === 0 && before !== null ? before.passes : { seats: passesOf(events), from: serverNow };
}

function endedAtAfter(before: HeldTable | null, view: TableView, serverNow: number): number | null {
  return view.phase.kind !== "matchOver" ? null : (before?.endedAt ?? serverNow);
}

function passesOf(events: readonly classic.ClassicTableEvent[]): Seat[] {
  return events.flatMap((event) => (event.type === "PASSED" ? [event.seat] : []));
}

/** The line on the table: the round's while it is played, and as it was left once it is over. */
function lineOf(view: TableView): readonly unknown[] {
  return view.phase.kind === "playing" ? view.phase.line.tiles : view.phase.result.line.tiles;
}

function lineAfter(before: LineTrack | null, events: readonly classic.ClassicTableEvent[], view: TableView): LineTrack {
  const line = events.reduce(stepLine, before);
  const count = lineOf(view).length;
  if (line !== null && line.round === view.round && line.count === count) {
    return line;
  }
  return unseenLine(view.round, count, events);
}

/** The line after one event: a round starts it anew; a tile played to the left moves its first tile along. */
function stepLine(line: LineTrack | null, event: classic.ClassicTableEvent): LineTrack | null {
  if (event.type === "ROUND_STARTED") {
    return { round: event.round, first: 0, count: 0, lastEnd: null };
  }
  if (event.type !== "PLAYED" || line === null) {
    return line;
  }
  const left = event.end === "left" && line.count > 0 ? 1 : 0;
  return { ...line, first: line.first + left, count: line.count + 1, lastEnd: event.end };
}

/** A line not seen from its start: its first tile is put in the middle; the tile just played, if any, is still lit. */
function unseenLine(round: number, count: number, events: readonly classic.ClassicTableEvent[]): LineTrack {
  const played = events.flatMap((event) => (event.type === "PLAYED" ? [event.end] : [])).at(-1);
  return { round, first: Math.floor(Math.max(0, count - 1) / 2), count, lastEnd: played ?? null };
}

function endingsAfter(before: Readonly<Record<number, RoundKind>>, view: TableView): Readonly<Record<number, RoundKind>> {
  if (view.phase.kind === "playing" || before[view.round] === view.phase.result.kind) {
    return before;
  }
  return { ...before, [view.round]: view.phase.result.kind };
}

function merged(held: readonly ChatLine[], lines: readonly ChatLine[]): readonly ChatLine[] {
  const known = new Set(held.map((line) => line.id));
  const all = [...held, ...lines.filter((line) => !known.has(line.id))];
  return all.sort((a, b) => a.at - b.at).slice(-CHAT_LINES);
}
