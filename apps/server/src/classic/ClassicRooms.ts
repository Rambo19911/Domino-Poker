import type { classic } from "@domino-poker/shared";

import type { ExtensionLink } from "../net/GatewayExtension.js";
import type { Clock, TurnTimerScheduler } from "../timers/TurnTimerScheduler.js";
import { ClassicAudience, type Person } from "./classicAudience.js";
import type { ClassicMatches } from "./classicMatches.js";
import type { ClassicMoney } from "./classicMoney.js";
import { planEffects, type Action } from "./classicPlan.js";
import { listOrder, roomSummary, roomView, seatOfPlayer } from "./classicView.js";
import type { MatchCancel, MatchSettlement } from "./ClassicStore.js";
import type { CloseReason, MatchSeat, OpenSeat, PlayerId, ResultSeat, Room, Seat } from "./room.js";
import { holders, RoomCell, RoomIndex, type Turn } from "./roomCell.js";
import type { Command, RoomEvent } from "./roomEvents.js";
import { parseNewRoom, parseRoomEvent } from "./roomInput.js";
import { SEATS } from "./roomParts.js";
import { createRoom, roomStep } from "./roomStep.js";

/**
 * The live Classic rooms (design 02, "Serveris"; 05; 07): one registry of
 * rooms in memory, each with its own queue (`RoomCell`), and everything that
 * carries out what `roomStep` decides: the fees through `ClassicMoney`, the
 * room's one timer, the room views to its seated and viewers, the list to its
 * listeners, the tables through `ClassicMatches`, and dropping a room once it
 * owes nothing.
 *
 * Order within one instant: every event of a room, a timer's included, is a
 * task in the room's queue, applied in the order it was queued. A deadline is
 * not applied before an event that was queued ahead of its timer's wake-up:
 * a "Leave" that reaches the room as its countdown runs out frees the seat and
 * refunds the fee, rather than losing it to a match that started a moment
 * before. Which deadline wins when two fall due together is the room's to say
 * (`roomStep`: closing first).
 *
 * A reconnect is queued as the connection is handed over, before the gateway
 * can pass on any frame of it, so the room sees its seated person back before
 * any command from that connection (6a: the owner's 10 s).
 */

/** 05, "Reāllaiks": the list is sent at most once per this, after the change that made it stale. */
export const LIST_COALESCE_MS = 200;

export interface ClassicRoomsDeps {
  readonly clock: Clock;
  readonly createScheduler: () => TurnTimerScheduler;
  readonly money: ClassicMoney;
  readonly matches: ClassicMatches;
  /** J19: the person plays in an MP room or a cup match now. */
  readonly busyElsewhere: (person: Person) => boolean;
  readonly newRoomId: () => string;
  readonly newSeed: () => string;
  readonly log: (line: string) => void;
}

type Handlers = { readonly [K in Action["kind"]]: (cell: RoomCell, prev: Room, action: Extract<Action, { readonly kind: K }>) => Promise<void> | void };

const frame = (message: classic.ClassicServerMessage): string => JSON.stringify(message);

export class ClassicRooms {
  private readonly cells = new Map<string, RoomCell>();
  private readonly index = new RoomIndex();
  private readonly audience = new ClassicAudience();
  private readonly listTimer: TurnTimerScheduler;
  private listDue = false;
  /** Debits under way: each ends as an `ENTRY_SETTLED` task of its room. */
  private readonly debits = new Set<Promise<void>>();
  private readonly handlers: Handlers;

  constructor(private readonly deps: ClassicRoomsDeps) {
    this.listTimer = deps.createScheduler();
    this.handlers = {
      debit: (cell, _prev, action) => this.debit(cell, action),
      refund: (_cell, _prev, action) => deps.money.refund({ entryId: action.entryId, userId: action.userId, fee: action.amount }),
      begin: (cell, _prev, action) => this.begin(cell, action),
      forfeit: (_cell, _prev, action) => deps.money.forfeit(action.matchId, action.entryId),
      settle: (cell, _prev, action) => this.settle(cell, action.settlement),
      cancel: (cell, _prev, action) => this.cancel(cell, action.cancel),
      botTakesOver: (_cell, _prev, action) => deps.matches.botTakesOver(action.matchId, action.seat),
      autopilot: (_cell, _prev, action) => deps.matches.autopilot(action.matchId, action.seat, action.on),
      timer: (cell, _prev, action) => this.setTimer(cell, action.at),
      changed: (cell, prev) => this.announce(cell, prev),
      closed: (cell, prev, action) => this.announceClosed(cell, prev, action.reason),
      forget: (cell) => this.forget(cell),
      reject: (cell, _prev, action) => this.tell(action.playerId, action.code, cell.id)
    };
  }

  // ---- connections ----

  /** A connection was handed over. A seated person sees their room at once, and the room sees them back. */
  connected(link: ExtensionLink, person: Person): void {
    this.audience.join(link, person);
    const cell = this.seatedCell(person.player.id);
    if (cell !== undefined) {
      this.sendRoom(link, cell);
      cell.enqueue((room) => this.decide(cell, room, { type: "RECONNECT", playerId: person.player.id }));
    }
  }

  /** The connection is gone. Its person is gone from their room only with their last connection. */
  disconnected(link: ExtensionLink): void {
    const person = this.audience.personOf(link);
    if (person === undefined || !this.audience.leave(link)) {
      return;
    }
    const cell = this.seatedCell(person.player.id);
    cell?.enqueue((room) => this.decide(cell, room, { type: "DISCONNECT", playerId: person.player.id }));
  }

  /** The connection views the room: sent it now and after every change, until it views another or none. */
  view(link: ExtensionLink, roomId: string): void {
    const cell = this.liveCell(roomId);
    if (cell === undefined) {
      this.audience.unview(link);
      link.send(frame({ type: "CLASSIC_ERROR", code: "room_not_found", roomId }));
      return;
    }
    this.audience.view(link, roomId);
    this.sendRoom(link, cell);
  }

  unview(link: ExtensionLink): void {
    this.audience.unview(link);
  }

  subscribe(link: ExtensionLink): void {
    this.audience.listen(link);
    link.send(this.listFrame());
  }

  unsubscribe(link: ExtensionLink): void {
    this.audience.unlisten(link);
  }

  // ---- what a person asks ----

  /** A new room with its creator at seat 0. Refused to a guest, to anyone seated, to an owner of an open room, to anyone playing elsewhere. */
  create(link: ExtensionLink, target: number, fee: number): void {
    const person = this.audience.personOf(link);
    if (person === undefined) {
      return;
    }
    const refusal = this.whyNotCreate(person);
    const parsed = parseNewRoom({ id: this.deps.newRoomId(), owner: person.player, target, fee });
    if (refusal !== undefined || !parsed.ok) {
      this.tell(person.player.id, refusal ?? (parsed.ok ? "invalid" : parsed.error));
      return;
    }
    const created = createRoom(parsed.value, this.deps.clock());
    const cell = new RoomCell(this.deps.clock(), created.room, this.deps.createScheduler(), (at, prev, actions) => this.carryOut(at, prev, actions), this.deps.log);
    cell.profiles.set(person.player.id, person.profile);
    this.cells.set(cell.id, cell);
    this.index.sync(undefined, created.room);
    this.deps.log(`[classic] room ${cell.id} created (target ${target}, fee ${fee})`);
    cell.enqueue((room) => ({ next: room, actions: planEffects(created.effects, undefined, () => []) }));
  }

  /** A command about a room. Its answer is the room view it changed, or a refusal. */
  command(link: ExtensionLink, roomId: string, command: Command): void {
    const person = this.audience.personOf(link);
    const cell = this.liveCell(roomId);
    if (person === undefined || cell === undefined) {
      link.send(frame({ type: "CLASSIC_ERROR", code: "room_not_found", roomId }));
      return;
    }
    cell.enqueue((room) => this.decideCommand(cell, room, person, command));
  }

  // ---- what the server says ----

  /** The table's match is over: `standings[0]` is 1st (R12). */
  matchEnded(roomId: string, matchId: string, standings: readonly Seat[]): void {
    const cell = this.cells.get(roomId);
    const parsed = parseRoomEvent({ type: "MATCH_ENDED", matchId, standings });
    if (cell !== undefined && parsed.ok) {
      cell.enqueue((room) => this.decide(cell, room, parsed.value));
    }
  }

  /** An admin (K11) or a deploy (K10) closes the room with a full refund. */
  close(roomId: string, reason: "admin" | "maintenance"): void {
    const cell = this.cells.get(roomId);
    cell?.enqueue((room) => this.decide(cell, room, { type: "CLOSE", reason }));
  }

  /** Whether the room is still in memory: open, or closed with a debit still to settle. The reconcile loop leaves its fees alone. */
  isLive(roomId: string): boolean {
    return this.cells.has(roomId);
  }

  /** Settles once no room has a task queued and no debit is under way. */
  async idle(): Promise<void> {
    for (;;) {
      const pending = [...[...this.cells.values()].map((cell) => cell.idle), ...this.debits];
      await Promise.all(pending);
      const after = [...[...this.cells.values()].map((cell) => cell.idle), ...this.debits];
      if (after.length === pending.length && after.every((one, at) => one === pending[at])) {
        return;
      }
    }
  }

  /** J22, K10: every room closed for maintenance with a full refund, and every money step of it done. */
  async stop(): Promise<void> {
    for (const roomId of [...this.cells.keys()]) {
      this.close(roomId, "maintenance");
    }
    await this.idle();
    this.listTimer.cancel();
    for (const cell of this.cells.values()) {
      cell.timer.cancel();
    }
  }

  // ---- deciding ----

  private decideCommand(cell: RoomCell, room: Room, person: Person, command: Command): Turn | undefined {
    const playerId = person.player.id;
    if (!this.audience.isPresent(playerId)) {
      // Nobody is left to hear the answer, and a seat taken now would be left at once.
      return undefined;
    }
    const refusal = command.type === "SIT" ? this.whyNotSit(person, cell.id) : undefined;
    if (refusal !== undefined) {
      this.tell(playerId, refusal, cell.id);
      return undefined;
    }
    if (command.type === "SIT") {
      cell.profiles.set(playerId, person.profile);
    }
    return this.decide(cell, room, { type: "COMMAND", player: person.player, command });
  }

  private decide(cell: RoomCell, room: Room, event: RoomEvent): Turn {
    const step = roomStep(room, event, this.deps.clock());
    this.index.sync(room, step.room);
    const ended = event.type === "MATCH_ENDED" && room.state === "PLAYING" && step.room.state !== "PLAYING" ? event.matchId : undefined;
    return { next: step.room, actions: planEffects(step.effects, ended, (matchId) => cell.matchEntries.get(matchId) ?? []) };
  }

  private whyNotCreate(person: Person): classic.ClassicErrorCode | undefined {
    if (!person.player.registered) {
      return "guests_cannot_create";
    }
    if (this.index.seatOf(person.player.id) !== undefined) {
      return "already_seated";
    }
    if (this.index.ownedBy(person.player.id) !== undefined) {
      return "has_open_room";
    }
    return this.deps.busyElsewhere(person) ? "busy_elsewhere" : undefined;
  }

  /** J19: one Classic seat per person, and none while they play elsewhere. A seat in this room is the room's to refuse. */
  private whyNotSit(person: Person, roomId: string): classic.ClassicErrorCode | undefined {
    const seated = this.index.seatOf(person.player.id);
    if (seated !== undefined && seated !== roomId) {
      return "already_seated";
    }
    return this.deps.busyElsewhere(person) ? "busy_elsewhere" : undefined;
  }

  // ---- carrying out ----

  private async carryOut(cell: RoomCell, prev: Room, actions: readonly Action[]): Promise<void> {
    for (const action of actions) {
      try {
        await (this.handlers[action.kind] as (cell: RoomCell, prev: Room, action: Action) => Promise<void> | void)(cell, prev, action);
      } catch (error) {
        this.deps.log(`[classic] room ${cell.id}: ${action.kind} failed (${error instanceof Error ? error.name : "unknown"})`);
      }
    }
  }

  /** The fee is taken beside the queue, so the room shows the seat reserved meanwhile; its outcome is the room's next task. */
  private debit(cell: RoomCell, action: Extract<Action, { readonly kind: "debit" }>): void {
    const seat = seatOfEntry(cell.room, action.entryId);
    const settled = this.deps.money
      .debit({ entryId: action.entryId, userId: action.userId, roomId: cell.id, seat, fee: action.amount })
      .then((ok) => cell.enqueue((room) => this.decide(cell, room, { type: "ENTRY_SETTLED", entryId: action.entryId, ok })));
    this.debits.add(settled);
    void settled.finally(() => this.debits.delete(settled));
  }

  private async begin(cell: RoomCell, action: Extract<Action, { readonly kind: "begin" }>): Promise<void> {
    const seed = this.deps.newSeed();
    cell.matchEntries.set(action.matchId, action.entryIds);
    await this.deps.money.begin({ matchId: action.matchId, roomId: cell.id, seed, target: action.target, fee: cell.room.fee, pot: action.pot, entryIds: action.entryIds });
    this.deps.matches.start({ roomId: cell.id, matchId: action.matchId, seed, target: action.target, players: action.players });
    this.deps.log(`[classic] match ${action.matchId} started (pot ${action.pot})`);
  }

  private async settle(cell: RoomCell, settlement: MatchSettlement): Promise<void> {
    await this.deps.money.settle(settlement);
    cell.matchEntries.delete(settlement.matchId);
    const paid = settlement.payouts.reduce((sum, payout) => sum + payout.amount, 0);
    this.deps.log(`[classic] match ${settlement.matchId} ended (paid ${paid}, burned ${settlement.burned})`);
  }

  private async cancel(cell: RoomCell, cancel: MatchCancel): Promise<void> {
    this.deps.matches.cancel(cancel.matchId);
    await this.deps.money.cancel(cancel);
    cell.matchEntries.delete(cancel.matchId);
    this.deps.log(`[classic] match ${cancel.matchId} cancelled (burned ${cancel.burned})`);
  }

  private setTimer(cell: RoomCell, at: number | null): void {
    if (at === null) {
      cell.timer.cancel();
      return;
    }
    cell.timer.schedule(at, () => cell.enqueue((room) => this.decide(cell, room, { type: "TIMER" })));
  }

  /** The room as it is now, to everyone seated before or after the change and to its viewers: a seat is never lost unheard. */
  private announce(cell: RoomCell, prev: Room): void {
    const room = cell.room;
    if (room.state === "CLOSED") {
      return;
    }
    for (const link of this.hearers(cell, prev)) {
      this.sendRoom(link, cell);
    }
    this.listChanged();
  }

  private announceClosed(cell: RoomCell, prev: Room, reason: CloseReason): void {
    const closed = frame({ type: "CLASSIC_ROOM_CLOSED", roomId: cell.id, reason });
    for (const link of this.hearers(cell, prev)) {
      link.send(closed);
    }
    this.listChanged();
    this.deps.log(`[classic] room ${cell.id} closed (${reason})`);
  }

  private forget(cell: RoomCell): void {
    cell.timer.cancel();
    this.cells.delete(cell.id);
  }

  private hearers(cell: RoomCell, prev: Room): ReadonlySet<ExtensionLink> {
    const people = new Set([...holders(prev), ...holders(cell.room)]);
    return new Set([...[...people].flatMap((playerId) => this.audience.linksOf(playerId)), ...this.audience.viewersOf(cell.id)]);
  }

  private sendRoom(link: ExtensionLink, cell: RoomCell): void {
    const room = cell.room;
    if (room.state === "CLOSED") {
      return;
    }
    const playerId = this.audience.personOf(link)?.player.id;
    const you = playerId === undefined ? null : seatOfPlayer(room, playerId);
    link.send(frame({ type: "CLASSIC_ROOM", serverNow: this.deps.clock(), room: roomView(room, cell.profiles), you }));
  }

  private tell(playerId: PlayerId, code: classic.ClassicErrorCode, roomId?: string): void {
    const refused = frame({ type: "CLASSIC_ERROR", code, ...(roomId !== undefined ? { roomId } : {}) });
    for (const link of this.audience.linksOf(playerId)) {
      link.send(refused);
    }
  }

  // ---- the list ----

  private listChanged(): void {
    if (this.listDue) {
      return;
    }
    this.listDue = true;
    this.listTimer.schedule(this.deps.clock() + LIST_COALESCE_MS, () => {
      this.listDue = false;
      const list = this.listFrame();
      for (const link of this.audience.listeners()) {
        link.send(list);
      }
    });
  }

  private listFrame(): string {
    const live = [...this.cells.values()].flatMap((cell) => {
      const room = cell.room;
      return room.state === "CLOSED" ? [] : [{ room, createdAt: cell.createdAt, profiles: cell.profiles }];
    });
    const rooms = live.sort(listOrder).map((one) => roomSummary(one.room, one.profiles));
    return frame({ type: "CLASSIC_ROOMS", serverNow: this.deps.clock(), rooms });
  }

  private liveCell(roomId: string): RoomCell | undefined {
    const cell = this.cells.get(roomId);
    return cell?.room.state === "CLOSED" ? undefined : cell;
  }

  private seatedCell(playerId: PlayerId): RoomCell | undefined {
    const roomId = this.index.seatOf(playerId);
    return roomId === undefined ? undefined : this.cells.get(roomId);
  }
}

/** The seat whose fee this is: the reserved seat that carries it. */
function seatOfEntry(room: Room, entryId: string): Seat {
  if (room.state === "CLOSED") {
    return 0;
  }
  const seats: readonly (OpenSeat | MatchSeat | ResultSeat)[] = room.seats;
  return SEATS.find((at) => {
    const seat = seats[at];
    return seat !== undefined && "entryId" in seat && seat.entryId === entryId;
  }) ?? 0;
}
