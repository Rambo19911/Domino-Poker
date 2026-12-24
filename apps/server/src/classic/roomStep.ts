import { cancelMatch, endMatch, leaveMatch, setConnected, startMatch } from "./match.js";
import { disconnectResult, dropSeat, leaveResult, leaveSeat, playAgain } from "./result.js";
import { addBot, allReady, closeBeforeMatch, disconnect, entrySeat, isPreMatch, leave, rematchOrStart, removeBot, settleSeat, sit, type PreMatchRoom } from "./preMatch.js";
import type { CloseReason, OpenSeat, Player, Room, ResultRoom, Rules, Seat, WaitingRoom } from "./room.js";
import { ROOM_TIMES } from "./roomConfig.js";
import type { Command, Effect, RoomEvent, Step } from "./roomEvents.js";
import { closedRoom, refuse, same, step } from "./roomParts.js";

/**
 * The life of a Classic room (design 05, "Istabas dzīves cikls"): one pure
 * function from a room, an event and the time to the next room and the
 * effects the shell must carry out. No I/O, no timers, no randomness: the
 * shell runs one room's events one at a time (07, "vienīgais rakstītājs").
 *
 * Each event goes to its handler, which looks at the room's state: that is
 * the state × event table of design 05, a row per handler. `finish` then adds
 * what follows from the change itself: the room's one timer, the broadcast,
 * the close notice, and `forget` once a closed room owes nothing.
 */

export type RegisteredPlayer = Player & { readonly registered: true };

export interface NewRoom {
  readonly id: string;
  readonly rules: Rules;
  /** Guests cannot create rooms (J20). */
  readonly owner: RegisteredPlayer;
  readonly target: number;
  readonly fee: number;
}

const FREE: OpenSeat = { kind: "free" };

/** The creator sits at seat 0 at once (05, "Gaita" 3). */
export function createRoom(input: NewRoom, now: number): Step<WaitingRoom> {
  const draft = { id: input.id, rules: input.rules, owner: input.owner.id, target: input.target, fee: input.fee, entries: 0, matches: 0, abandoned: [] };
  const taking = entrySeat(draft, input.owner, 0);
  const room: WaitingRoom = {
    ...draft,
    entries: 1,
    state: "WAITING",
    seats: [taking.seat, FREE, FREE, FREE],
    ownerGoneAt: null,
    expiresAt: now + ROOM_TIMES.waitingMs
  };
  return { room, effects: [...taking.effects, { kind: "timer", at: room.expiresAt }, { kind: "changed" }] };
}

export function roomStep(room: Room, event: RoomEvent, now: number): Step<Room> {
  return finish(room, onEvent(room, event, now));
}

function onEvent(room: Room, event: RoomEvent, now: number): Step<Room> {
  switch (event.type) {
    case "COMMAND":
      return onCommand(room, event.player, event.command, now);
    case "DISCONNECT":
      return onDisconnect(room, event.playerId, now);
    case "RECONNECT":
      return onReconnect(room, event.playerId);
    case "ENTRY_SETTLED":
      return onSettled(room, event.entryId, event.ok, now);
    case "TIMER":
      return onTimer(room, now);
    case "MATCH_ENDED":
      return room.state === "PLAYING" ? endMatch(room, event.matchId, event.standings, now) : same(room);
    case "CLOSE":
      return close(room, event.reason);
  }
}

function onCommand(room: Room, player: Player, command: Command, now: number): Step<Room> {
  switch (command.type) {
    case "SIT":
      return onSit(room, player, command.seat, now);
    case "ADD_BOT":
      return onAddBot(room, player, command.seat, now);
    case "REMOVE_BOT":
      return onRemoveBot(room, player, command.seat, now);
    case "LEAVE":
      return onLeave(room, player.id, now);
    case "PLAY_AGAIN":
      return onPlayAgain(room, player, now);
  }
}

function onSit(room: Room, player: Player, seat: Seat, now: number): Step<Room> {
  return room.state === "WAITING" ? sit(room, player, seat, now) : refuse(room, player.id, "wrong_state");
}

function onAddBot(room: Room, player: Player, seat: Seat, now: number): Step<Room> {
  return room.state === "WAITING" ? addBot(room, player, seat, now) : refuse(room, player.id, "wrong_state");
}

function onRemoveBot(room: Room, player: Player, seat: Seat, now: number): Step<Room> {
  return isPreMatch(room) ? removeBot(room, player, seat, now) : refuse(room, player.id, "wrong_state");
}

function onPlayAgain(room: Room, player: Player, now: number): Step<Room> {
  return room.state === "RESULT" ? playAgain(room, player, now) : refuse(room, player.id, "wrong_state");
}

function onLeave(room: Room, playerId: string, now: number): Step<Room> {
  if (isPreMatch(room)) {
    return leave(room, playerId, now);
  }
  switch (room.state) {
    case "PLAYING":
      return leaveMatch(room, playerId);
    case "RESULT":
      return leaveResult(room, playerId);
    case "LAST_RESULT":
      return leaveSeat(room, playerId);
    case "CLOSED":
      return refuse(room, playerId, "wrong_state");
  }
}

function onDisconnect(room: Room, playerId: string, now: number): Step<Room> {
  if (isPreMatch(room)) {
    return disconnect(room, playerId, now);
  }
  switch (room.state) {
    case "PLAYING":
      return setConnected(room, playerId, false);
    case "RESULT":
      return disconnectResult(room, playerId, now);
    case "LAST_RESULT":
      return dropSeat(room, playerId);
    case "CLOSED":
      return same(room);
  }
}

/** The owner back within the grace: the room goes on. Anyone else who reconnects has no seat to return to. */
function onReconnect(room: Room, playerId: string): Step<Room> {
  if (room.state === "PLAYING") {
    return setConnected(room, playerId, true);
  }
  if ((isPreMatch(room) || room.state === "RESULT") && playerId === room.owner && room.ownerGoneAt !== null) {
    return step({ ...room, ownerGoneAt: null });
  }
  return same(room);
}

/** A debit whose seat is gone is refunded if it went through (K9); otherwise it settles a reserved seat. */
function onSettled(room: Room, entryId: string, ok: boolean, now: number): Step<Room> {
  const owed = room.abandoned.find((one) => one.entryId === entryId);
  if (owed !== undefined) {
    const effects: readonly Effect[] = ok ? [{ kind: "refund", entryId, userId: owed.userId, amount: room.fee }] : [];
    return step({ ...room, abandoned: room.abandoned.filter((one) => one !== owed) }, effects);
  }
  return room.state === "WAITING" || room.state === "REMATCH" ? settleSeat(room, entryId, ok, now) : same(room);
}

/**
 * 07, "Sacensības": closing beats the countdown's end, so the owner's grace is
 * looked at first. Leaving and removing a bot beat it too: they are applied to
 * the room as it is, so one that the shell runs before the `TIMER` wins. A last
 * result has no owner to wait for: its one deadline closes it (J14), and nobody
 * closed it: the game is over.
 */
function onTimer(room: Room, now: number): Step<Room> {
  switch (room.state) {
    case "PLAYING":
    case "CLOSED":
      return same(room);
    case "LAST_RESULT":
      return room.closesAt <= now ? close(room, "game_over") : same(room);
    default:
      return room.ownerGoneAt !== null && room.ownerGoneAt <= now ? close(room, "owner_gone") : whenDue(room, now);
  }
}

function whenDue(room: PreMatchRoom | ResultRoom, now: number): Step<Room> {
  switch (room.state) {
    case "WAITING":
      return room.expiresAt <= now ? close(room, "expired") : same(room);
    case "COUNTDOWN":
      return room.startsAt <= now ? startMatch(room, room.seats, []) : same(room);
    case "REMATCH":
      return rematchOrStart(room, [], now);
    case "RESULT":
      return room.decideBy <= now ? close(room, "game_over") : same(room);
  }
}

function close(room: Room, reason: CloseReason): Step<Room> {
  if (isPreMatch(room)) {
    return closeBeforeMatch(room, reason);
  }
  if (room.state === "PLAYING") {
    return cancelMatch(room, reason);
  }
  return room.state === "CLOSED" ? same(room) : step(closedRoom(room, reason));
}

/** When the room next needs a `TIMER`, if ever. */
export function nextDeadline(room: Room): number | null {
  switch (room.state) {
    case "WAITING":
      return earliest(room.expiresAt, room.ownerGoneAt);
    case "COUNTDOWN":
      return earliest(room.startsAt, room.ownerGoneAt);
    case "REMATCH":
      return earliest(allReady(room.seats) ? room.startsAt : null, room.ownerGoneAt);
    case "RESULT":
      return earliest(room.decideBy, room.ownerGoneAt);
    case "LAST_RESULT":
      return room.closesAt;
    case "PLAYING":
    case "CLOSED":
      return null;
  }
}

function earliest(...deadlines: readonly (number | null)[]): number | null {
  const set = deadlines.filter((deadline): deadline is number => deadline !== null);
  return set.length === 0 ? null : Math.min(...set);
}

function finish(prev: Room, done: Step<Room>): Step<Room> {
  const next = done.room;
  return { room: next, effects: [...done.effects, ...timerChange(prev, next), ...announce(prev, next)] };
}

function timerChange(prev: Room, next: Room): readonly Effect[] {
  const at = nextDeadline(next);
  return nextDeadline(prev) === at ? [] : [{ kind: "timer", at }];
}

/** `abandoned` is the room's own book-keeping; the seated and the viewers do not see it. */
function viewChanged(prev: Room, next: Room): boolean {
  return Object.entries(next).some(([key, value]) => key !== "abandoned" && Reflect.get(prev, key) !== value);
}

function announce(prev: Room, next: Room): readonly Effect[] {
  if (next.state !== "CLOSED") {
    return viewChanged(prev, next) ? [{ kind: "changed" }] : [];
  }
  const notice: readonly Effect[] = prev.state === "CLOSED" ? [] : [{ kind: "closed", reason: next.reason }];
  const owesNothing = next.abandoned.length === 0 && (prev.state !== "CLOSED" || prev.abandoned.length > 0);
  return owesNothing ? [...notice, { kind: "forget" }] : notice;
}
