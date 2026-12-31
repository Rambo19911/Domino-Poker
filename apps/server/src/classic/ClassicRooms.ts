import { isDeepStrictEqual } from "node:util";

import { classic, type CupTableChatErrorCode, type GiftRequest, type ReactionId } from "@domino-poker/shared";

import type { SaidTexts } from "../chat/SaidTexts.js";
import { TableChat } from "../chat/tableChat.js";
import { failureKind } from "../cup/failureKind.js";
import type { SatTogether } from "../letters/meetings.js";
import type { ExtensionLink } from "../net/GatewayExtension.js";
import { noGiftTill, type GiftTill } from "../reactions/GiftTill.js";
import { TableGifts, type GiftSender, type GiftVerdict } from "../reactions/TableGifts.js";
import { TableReactions, type ReactionVerdict, type TableSender } from "../reactions/TableReactions.js";
import { askLightningSeats, type LightningOwners } from "../store/lightning.js";
import type { Clock, TurnTimerScheduler } from "../timers/TurnTimerScheduler.js";
import { ClassicAudience, type Person } from "./classicAudience.js";
import { matchIdOf } from "./classicLedger.js";
import type { ClassicMatches, SeatMove, TableHost } from "./classicMatches.js";
import type { ClassicMoney } from "./classicMoney.js";
import { planEffects, type Action } from "./classicPlan.js";
import { tableFrame } from "./classicTableView.js";
import { listOrder, roomSummary, roomView, seatOfPlayer, type LiveRoom, type Profile, type Profiles } from "./classicView.js";
import type { MatchCancel, MatchSettlement } from "./ClassicStore.js";
import type { CloseReason, PlayerId, Room, Rules, Seat, Seats } from "./room.js";
import { holders, RoomCell, RoomIndex, type Turn } from "./roomCell.js";
import type { Command, MatchPlayer, RoomEvent } from "./roomEvents.js";
import { parseNewRoom, parseRoomEvent } from "./roomInput.js";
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
 *
 * The table of a room's match (`ClassicMatches`) changes in the same queue: a
 * move, a chat line that counts as acting, and the table's own wake-ups are
 * tasks of the room, so a room and its table have one writer. Each room has
 * one chat (J6) for the seated and the viewers, the cup's `TableChat`; a guest
 * cannot write in it (J20).
 *
 * A room is for Classic or for All Fives, and a page from before All Fives must
 * not be told of the second: it would show it as Classic's. So everything a
 * room says, everything asked of it and whether its people are there goes by
 * `mayHear`. For such a page the room does not exist.
 */

/** 05, "Reāllaiks": the list is sent at most once per this, after the change that made it stale. */
export const LIST_COALESCE_MS = 200;

export interface ClassicRoomsDeps {
  readonly clock: Clock;
  readonly createScheduler: () => TurnTimerScheduler;
  readonly money: ClassicMoney;
  /** The tables, given the rooms' side of them. */
  readonly matches: (host: TableHost) => ClassicMatches;
  /** Masks blocked words in every chat line: the lobby's filter, or none. */
  readonly chatFilter?: ((text: string) => string) | undefined;
  /** Where every line of the rooms' chats is remembered as said: the lobby's own, for the translation. */
  readonly said?: SaidTexts | undefined;
  /** Asked as a match starts; without it nobody plays with Lightning. */
  readonly lightningOwners?: LightningOwners | undefined;
  /** Told who plays a match, as it starts and at its end; without it nobody is. */
  readonly satTogether?: SatTogether | undefined;
  /** What an account owns, asked as it sends a sticker; without it nobody owns one. */
  readonly listOwned?: ((userId: string) => Promise<readonly string[]>) | undefined;
  /** Where gifts are paid for, one for every game of the server; without it nobody has coins for one. */
  readonly gifts?: GiftTill | undefined;
  /** J19: the person plays in an MP room or a cup match now. */
  readonly busyElsewhere: (person: Person) => boolean;
  /**
   * Whether a new match may be made ready now; not while an update comes. A
   * countdown that already runs still starts its match.
   */
  readonly mayStartGame: () => boolean;
  /** A match started or is over, and `playingHumans` counts it so. */
  readonly matchChanged: () => void;
  /** Rooms for All Fives may be opened too (`CLASSIC_FIVES`); without it, Classic's alone. */
  readonly fives?: boolean | undefined;
  readonly newRoomId: () => string;
  readonly newSeed: () => string;
  readonly log: (line: string) => void;
}

/** A room that is not closed, with the people it has had. */
export interface OpenRoom {
  readonly room: LiveRoom;
  readonly createdAt: number;
  readonly profiles: Profiles;
}

/** The room list as one kind of page is sent it. */
interface RoomList {
  /** With the rooms for All Fives, for the pages offered the game. */
  readonly fives: boolean;
  readonly timer: TurnTimerScheduler;
  /** The timer is set. */
  due: boolean;
}

/** What brings a match nearer. The rest of the commands only undo. */
const TOWARDS_A_MATCH: readonly Command["type"][] = ["SIT", "ADD_BOT", "PLAY_AGAIN"];

type Handlers = { readonly [K in Action["kind"]]: (cell: RoomCell, prev: Room, action: Extract<Action, { readonly kind: K }>) => Promise<void> | void };

const knowsFives = (link: ExtensionLink): boolean => link.capabilities?.includes(classic.FIVES_CAPABILITY) === true;

/** The one rule of who may be told of a room: a Classic one everybody, an All Fives one only a page that knows the game. */
const mayHear = (link: ExtensionLink, { rules }: Pick<Room, "rules">): boolean => rules === "classic" || knowsFives(link);

/** The accounts that play for the room's pot: each has paid a fee into it. */
const accountsAtStake = (room: Room): readonly PlayerId[] =>
  room.state === "PLAYING" && room.pot > 0 ? room.seats.flatMap((seat) => (seat.kind === "human" && seat.player.registered ? [seat.player.id] : [])) : [];

/** A guest and a bot have none. */
const accountOf = (player: MatchPlayer): PlayerId | undefined => (player.kind === "human" && player.registered ? player.playerId : undefined);

const frame = (message: classic.ClassicServerMessage): string => JSON.stringify(message);

/** The cup chat's refusals as Classic says them. */
const CHAT_REFUSALS: Readonly<Record<CupTableChatErrorCode, classic.ClassicErrorCode>> = {
  CUP_TABLE_CHAT_BUSY: "chat_busy",
  CUP_TABLE_CHAT_RATE_LIMITED: "chat_rate_limited",
  CUP_TABLE_CHAT_BAD_TEXT: "chat_bad_text",
  CUP_TABLE_CHAT_NOT_AT_TABLE: "not_playing"
};

/** Why a gift was not taken, as Classic says it: a guest may have only what is free, and a gift to oneself is no request. */
const giftRefusal = (error: Extract<GiftVerdict, { readonly ok: false }>["error"]): classic.ClassicRefusalCode =>
  error === "account_needed" ? "guests_free_only" : error === "own_seat" ? "invalid" : error;

/** The seat the person plays in the room's match of that number, while it is on. */
const seatInMatch = (room: Room, match: number, playerId: PlayerId): Seat | undefined =>
  room.state === "PLAYING" && room.matches === match ? (seatOfPlayer(room, playerId) ?? undefined) : undefined;

export class ClassicRooms {
  private readonly cells = new Map<string, RoomCell>();
  private readonly index = new RoomIndex();
  private readonly audience = new ClassicAudience();
  /**
   * One, or two on a server with All Fives, each with its own time: a change of an All Fives
   * room sends an old page nothing, not even the same list again.
   */
  private readonly lists: readonly RoomList[];
  /** Debits under way: each ends as an `ENTRY_SETTLED` task of its room. */
  private readonly debits = new Set<Promise<void>>();
  private readonly handlers: Handlers;
  private readonly matches: ClassicMatches;
  private readonly giftTill: GiftTill;

  constructor(private readonly deps: ClassicRoomsDeps) {
    this.lists = (deps.fives === true ? [false, true] : [false]).map((fives) => ({ fives, timer: deps.createScheduler(), due: false }));
    this.giftTill = deps.gifts ?? noGiftTill();
    this.matches = deps.matches({
      queue: (roomId, task) => this.cells.get(roomId)?.enqueue(() => (task(), undefined)),
      ended: (roomId, matchId, standings) => this.matchEnded(roomId, matchId, standings),
      roundOver: (roomId, round) => this.roundOver(roomId, round),
      tell: (roomId, frameFor) => this.tellTable(roomId, frameFor)
    });
    this.handlers = {
      debit: (cell, _prev, action) => this.debit(cell, action),
      refund: (_cell, _prev, action) => deps.money.refund({ entryId: action.entryId, userId: action.userId, fee: action.amount }),
      begin: (cell, _prev, action) => this.begin(cell, action),
      forfeit: (_cell, _prev, action) => deps.money.forfeit(action.matchId, action.entryId),
      settle: (cell, _prev, action) => this.settle(cell, action.settlement),
      cancel: (cell, _prev, action) => this.cancel(cell, action.cancel),
      botTakesOver: (_cell, _prev, action) => this.matches.botTakesOver(action.matchId, action.seat),
      autopilot: (_cell, _prev, action) => this.matches.autopilot(action.matchId, action.seat, action.on),
      timer: (cell, _prev, action) => this.setTimer(cell, action.at),
      changed: (cell, prev) => this.announce(cell, prev),
      closed: (cell, prev, action) => this.announceClosed(cell, prev, action.reason),
      forget: (cell) => this.forget(cell),
      reject: (cell, _prev, action) => this.tell(action.playerId, action.code, cell.room)
    };
  }

  // ---- connections ----

  /** A connection was handed over. A seated person sees their room at once, and the room sees them back: neither, if the page may not hear of it. */
  connected(link: ExtensionLink, person: Person): void {
    this.audience.join(link, person);
    const cell = this.seatedCell(link, person.player.id);
    if (cell !== undefined) {
      this.show(link, cell);
      cell.enqueue((room) => this.decide(cell, room, { type: "RECONNECT", playerId: person.player.id }));
    }
    // The gateway has just read who they are: the name, the picture and the clothes are taken over together.
    this.showAnew(person.player.id, person.profile);
  }

  /** What the connection's person wears changed. The rest of their profile is as old as the connection, and another one may be newer. */
  profileChanged(link: ExtensionLink, person: Person): void {
    this.audience.join(link, person);
    this.showAnew(person.player.id, { loadout: person.profile.loadout });
  }

  /**
   * The connection is gone. Its person is gone from their room only with their last connection that
   * may hear of it, whatever else they have open. Returns them once they have no connection at all.
   */
  disconnected(link: ExtensionLink): Person | undefined {
    const playerId = this.audience.personAt(link).player.id;
    const cell = this.seatedCell(link, playerId);
    const gone = this.audience.leave(link);
    if (cell !== undefined && !this.isPresent(playerId, cell.room)) {
      cell.enqueue((room) => this.decide(cell, room, { type: "DISCONNECT", playerId }));
    }
    return gone;
  }

  /** The connection views the room: sent it now and after every change, until it views another or none. */
  view(link: ExtensionLink, roomId: string): void {
    const cell = this.cellFor(link, roomId);
    if (cell === undefined) {
      this.audience.unview(link);
      link.send(frame({ type: "CLASSIC_ERROR", code: "room_not_found", roomId }));
      return;
    }
    this.audience.view(link, roomId);
    this.show(link, cell);
  }

  unview(link: ExtensionLink): void {
    this.audience.unview(link);
  }

  subscribe(link: ExtensionLink): void {
    this.audience.listen(link);
    link.send(this.listFrame(this.offersFives(link)));
  }

  unsubscribe(link: ExtensionLink): void {
    this.audience.unlisten(link);
  }

  // ---- what a person asks ----

  /** A new room with its creator at seat 0. Refused to a guest, to anyone seated, to an owner of an open room, to anyone playing elsewhere. */
  create(link: ExtensionLink, target: number, fee: number, rules: Rules = "classic"): void {
    const person = this.audience.personAt(link);
    if (rules === "fives" && !this.offersFives(link)) {
      link.send(frame({ type: "CLASSIC_ERROR", code: "invalid" }));
      return;
    }
    // The rules refuse a guest (J20); the gateway's schema has already refused a target or a fee out of range.
    const parsed = parseNewRoom({ id: this.deps.newRoomId(), rules, owner: person.player, target, fee });
    if (!parsed.ok) {
      return this.tell(person.player.id, parsed.error, { rules });
    }
    const refusal = this.whyNotCreate(person);
    if (refusal !== undefined) {
      return this.tell(person.player.id, refusal, { rules });
    }
    const created = createRoom(parsed.value, this.deps.clock());
    const chat = new TableChat<classic.ClassicChatLine["author"]>(this.deps.clock, this.deps.chatFilter, this.deps.said);
    const reactions = new TableReactions(this.deps.listOwned ?? (async () => []));
    const cell = new RoomCell(this.deps.clock(), created.room, this.deps.createScheduler(), chat, reactions, (at, prev, actions) => this.carryOut(at, prev, actions), this.deps.log);
    cell.profiles.set(person.player.id, person.profile);
    this.cells.set(cell.id, cell);
    this.index.sync(undefined, created.room);
    this.deps.log(`[classic] room ${cell.id} created (target ${target}, fee ${fee})`);
    cell.enqueue((room) => ({ next: room, actions: planEffects(created.effects, undefined, () => []) }));
  }

  /** A command about a room. Its answer is the room view it changed, or a refusal. */
  command(link: ExtensionLink, roomId: string, command: Command): void {
    const person = this.audience.personAt(link);
    const cell = this.cellFor(link, roomId);
    if (cell === undefined) {
      link.send(frame({ type: "CLASSIC_ERROR", code: "room_not_found", roomId }));
      return;
    }
    // By its turn in the queue the person may be shown as something newer: what they wear is read after they connect, and a new name comes with a new connection.
    cell.enqueue((room) => this.decideCommand(cell, room, this.audience.latest(link, person), command));
  }

  /**
   * A "Leave" pressed while the link was lost, in the match `pressedIn` or before one. If it does not hold any more, the
   * connection alone is told, and shown the room its person still sits in.
   */
  leaveLate(link: ExtensionLink, roomId: string, pressedIn: string | null): void {
    const cell = this.cellFor(link, roomId);
    if (cell === undefined) {
      link.send(frame({ type: "CLASSIC_ERROR", code: "room_not_found", roomId }));
      return;
    }
    cell.enqueue((room) => {
      const person = this.audience.find(link);
      if (person === undefined) {
        // The link is lost again: the page says it anew on the next one.
        return undefined;
      }
      if (this.lateLeaveHolds(link, person, room, pressedIn)) {
        return this.decideCommand(cell, room, person, { type: "LEAVE" });
      }
      link.send(frame({ type: "CLASSIC_ERROR", code: "wrong_state", roomId }));
      this.show(link, cell);
      return undefined;
    });
  }

  /** A seated person's move. Its answer is the table it changed, or a refusal. */
  play(link: ExtensionLink, roomId: string, move: SeatMove): void {
    const person = this.audience.personAt(link);
    const cell = this.cellFor(link, roomId);
    if (cell === undefined) {
      link.send(frame({ type: "CLASSIC_ERROR", code: "room_not_found", roomId }));
      return;
    }
    if (cell.room.rules === "classic" && (move.end === "up" || move.end === "down")) {
      // A Classic line has two ends. No page asks for a third, so it is no act of the seat's person either (K7).
      link.send(frame({ type: "CLASSIC_ERROR", code: "illegal_play", roomId }));
      return;
    }
    cell.enqueue((room) => {
      const at = room.state === "PLAYING" ? seatOfPlayer(room, person.player.id) : null;
      const refusal = at === null ? "not_playing" : this.matches.play(matchIdOf(room.id, room.matches), at, move);
      if (refusal !== undefined) {
        this.tell(person.player.id, refusal, cell.room);
      }
      return undefined;
    });
  }

  /** A line for the room's chat from someone at the room: seated, or viewing it from this connection (J6). Never a guest's (J20). */
  chat(link: ExtensionLink, roomId: string, text: string): void {
    const person = this.audience.personAt(link);
    const cell = this.cellFor(link, roomId);
    if (!person.player.registered || cell === undefined) {
      link.send(frame({ type: "CLASSIC_ERROR", code: person.player.registered ? "room_not_found" : "guests_cannot_chat", roomId }));
      return;
    }
    cell.enqueue((room) => {
      this.say(cell, room, link, person, text);
      return undefined;
    });
  }

  /**
   * A reaction to the room's match from a person who plays in it. It takes its place among the
   * moves in the room's queue, which never waits for it, and neither the room nor its table is
   * told: it is no act of theirs either (K7).
   */
  react(link: ExtensionLink, roomId: string, reactionId: ReactionId): void {
    const { player, userId } = this.audience.personAt(link);
    const cell = this.cellFor(link, roomId);
    if (cell === undefined) {
      link.send(frame({ type: "CLASSIC_ERROR", code: "room_not_found", roomId }));
      return;
    }
    const sentAt = this.deps.clock();
    cell.enqueue(({ matches }) => {
      const sender: TableSender = { userId, seatNow: () => seatInMatch(cell.room, matches, player.id) };
      const verdict = cell.reactions.send(sender, reactionId, sentAt);
      if (verdict instanceof Promise) {
        void verdict.catch((error: unknown) => this.unread(cell, error)).then((late) => this.answerReaction(cell, player.id, late));
      } else {
        this.answerReaction(cell, player.id, verdict);
      }
      return undefined;
    });
  }

  /**
   * A gift from a person who plays in the room's match to another seat of it. It takes its place
   * in the room's queue and is paid beside it: no move waits, and neither the room nor its table
   * is told, so no step, record or version knows of it.
   */
  give(link: ExtensionLink, roomId: string, request: GiftRequest): void {
    const { player, userId } = this.audience.personAt(link);
    const cell = this.cellFor(link, roomId);
    if (cell === undefined) {
      link.send(frame({ type: "CLASSIC_ERROR", code: "room_not_found", roomId }));
      return;
    }
    cell.enqueue(({ matches }) => {
      const matchOn = (): boolean => cell.room.state === "PLAYING" && cell.room.matches === matches;
      const sender: GiftSender = { userId, seatNow: () => seatInMatch(cell.room, matches, player.id), matchOn };
      const verdict: GiftVerdict | Promise<GiftVerdict> = cell.gifts?.send(sender, request, this.deps.clock()) ?? { ok: false, error: "not_playing" };
      if (verdict instanceof Promise) {
        void verdict.catch((error: unknown) => this.unpaid(cell, error)).then((late) => this.answerGift(cell, player.id, late));
      } else {
        this.answerGift(cell, player.id, verdict);
      }
      return undefined;
    });
  }

  // ---- what the server says ----

  /** The table's match is over: `standings[0]` is 1st (R12). */
  matchEnded(roomId: string, matchId: string, standings: readonly Seat[]): void {
    const cell = this.cells.get(roomId);
    cell?.enqueue(async (room) => {
      // Asked as the match's end is decided: an account can be deleted by another server, which has no line to its person here.
      const deleted = await this.deps.money.deleted(accountsAtStake(room));
      const parsed = parseRoomEvent({ type: "MATCH_ENDED", matchId, standings, deleted });
      return parsed.ok ? this.decide(cell, room, parsed.value) : undefined;
    });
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

  /** Every room that is not closed, as it is now. */
  open(): readonly OpenRoom[] {
    return [...this.cells.values()].flatMap(({ room, createdAt, profiles }) => (room.state === "CLOSED" ? [] : [{ room, createdAt, profiles }]));
  }

  /** People at matches that are on, disconnected ones included. */
  playingHumans(): number {
    const seats = [...this.cells.values()].flatMap(({ room }) => (room.state === "PLAYING" ? room.seats : []));
    return seats.filter((seat) => seat.kind === "human").length;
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
    // Every room owes nothing once its refunds are done, and is forgotten with its timer.
    await this.idle();
    this.lists.forEach(({ timer }) => timer.cancel());
  }

  // ---- deciding ----

  private decideCommand(cell: RoomCell, room: Room, person: Person, command: Command): Turn | undefined {
    const playerId = person.player.id;
    if (!this.isPresent(playerId, room)) {
      // Nobody is left to hear the answer, and a seat taken now would be left at once.
      return undefined;
    }
    const refusal = this.whyNotCommand(person, room, command);
    if (refusal !== undefined) {
      this.tell(playerId, refusal, room);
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

  /** It costs no fee but that of the match it was pressed in, and its person is not there from another device, where they may have played on. */
  private lateLeaveHolds(link: ExtensionLink, { player }: Person, room: Room, pressedIn: string | null): boolean {
    const isElsewhere = this.linksTo(player.id, room).some(({ clientId }) => clientId !== link.clientId);
    return !isElsewhere && (room.state !== "PLAYING" || matchIdOf(room.id, room.matches) === pressedIn);
  }

  private whyNotCommand(person: Person, room: Room, command: Command): classic.ClassicErrorCode | undefined {
    if (TOWARDS_A_MATCH.includes(command.type) && !this.deps.mayStartGame()) {
      return "wrong_state";
    }
    return command.type === "SIT" ? this.whyNotSit(person, room.id) : undefined;
  }

  private whyNotCreate(person: Person): classic.ClassicErrorCode | undefined {
    if (!this.deps.mayStartGame()) {
      return "wrong_state";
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
    if ((prev.state === "PLAYING") !== (cell.room.state === "PLAYING")) {
      this.deps.matchChanged();
    }
    for (const action of actions) {
      try {
        await (this.handlers[action.kind] as (cell: RoomCell, prev: Room, action: Action) => Promise<void> | void)(cell, prev, action);
      } catch (error) {
        // The rest of the change is still carried out: a table that failed to start does not keep a refund from being paid.
        this.deps.log(`[classic] room ${cell.id}: ${action.kind} failed (${failureKind(error)})`);
      }
    }
  }

  /** The fee is taken beside the queue, so the room shows the seat reserved meanwhile; its outcome is the room's next task. */
  private debit(cell: RoomCell, action: Extract<Action, { readonly kind: "debit" }>): void {
    const settled = this.deps.money
      .debit({ entryId: action.entryId, userId: action.userId, roomId: cell.id, seat: action.seat, fee: action.amount })
      .then((ok) => cell.enqueue((room) => this.decide(cell, room, { type: "ENTRY_SETTLED", entryId: action.entryId, ok })));
    this.debits.add(settled);
    void settled.finally(() => this.debits.delete(settled));
  }

  private async begin(cell: RoomCell, action: Extract<Action, { readonly kind: "begin" }>): Promise<void> {
    const { matchId, rules, target } = action;
    const seed = this.deps.newSeed();
    cell.gifts = new TableGifts(this.giftTill, matchId, this.deps.clock());
    cell.matchEntries.set(matchId, action.entryIds);
    await this.deps.money.begin({ matchId, roomId: cell.id, rules, seed, target, fee: cell.room.fee, pot: action.pot, entryIds: action.entryIds });
    const lightningSeats = await this.lightningSeatsOf(action.players);
    this.matches.start({ roomId: cell.id, matchId, rules, seed, target, players: action.players, ...(lightningSeats.length > 0 ? { lightningSeats } : {}) });
    this.deps.satTogether?.(action.players.map(accountOf).filter((userId) => userId !== undefined));
    this.deps.log(`[classic] match ${matchId} started (pot ${action.pot})`);
  }

  /** A guest and a bot own nothing: only an account is asked about. */
  private async lightningSeatsOf(players: Seats<MatchPlayer>): Promise<readonly Seat[]> {
    const { lightningOwners } = this.deps;
    return lightningOwners === undefined ? [] : askLightningSeats(players.map(accountOf), lightningOwners);
  }

  /** The match's end in the books: its money, and with it its record if its table is here (J21: a match that ended normally). */
  private async settle(cell: RoomCell, settlement: MatchSettlement): Promise<void> {
    const record = this.matches.record(settlement.matchId, settlement.payouts);
    this.deps.satTogether?.(record?.seats.flatMap((seat) => (seat.player === "human" ? [seat.userId] : [])) ?? []);
    await this.deps.money.settle(record === undefined ? settlement : { ...settlement, record });
    cell.matchEntries.delete(settlement.matchId);
    const paid = settlement.payouts.reduce((sum, payout) => sum + payout.amount, 0);
    this.deps.log(`[classic] match ${settlement.matchId} ended (paid ${paid}, burned ${settlement.burned})`);
  }

  private async cancel(cell: RoomCell, cancel: MatchCancel): Promise<void> {
    this.matches.cancel(cancel.matchId);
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
    for (const link of this.hearers(cell, prev)) {
      this.sendRoom(link, cell);
    }
    this.listChanged(cell.room);
  }

  /**
   * Every room that shows the person, at a seat or as its owner who has left
   * it, shows them as they are now, and everyone there is sent it if that is
   * something else. Nothing the room decides by changes. The list is due for a
   * name or a picture; it carries no looks. A look not read yet is not "wears
   * nothing": the one shown stays.
   */
  private showAnew(playerId: PlayerId, newer: Partial<Profile>): void {
    for (const cell of this.cells.values()) {
      if (cell.profiles.has(playerId)) {
        cell.enqueue((room) => (this.takeOver(cell, room, playerId, newer), undefined));
      }
    }
  }

  private takeOver(cell: RoomCell, room: Room, playerId: PlayerId, newer: Partial<Profile>): void {
    const shown = cell.profiles.get(playerId);
    if (shown === undefined || (room.owner !== playerId && !holders(room).includes(playerId))) {
      return;
    }
    const next: Profile = { ...shown, ...newer, loadout: newer.loadout ?? shown.loadout };
    const isListedAnew = next.name !== shown.name || next.avatar !== shown.avatar;
    if (!isListedAnew && isDeepStrictEqual(next.loadout ?? {}, shown.loadout ?? {})) {
      return;
    }
    cell.profiles.set(playerId, next);
    for (const link of this.hearers(cell, room)) {
      this.sendRoom(link, cell);
    }
    if (isListedAnew) {
      this.listChanged(room);
    }
  }

  private announceClosed(cell: RoomCell, prev: Room, reason: CloseReason): void {
    // A page from before `gameOver` refuses a whole message for a reason it does not know, and would stay in the room.
    const said = reason === "game_over" ? ({ reason: "owner_left", gameOver: true } as const) : { reason };
    const closed = frame({ type: "CLASSIC_ROOM_CLOSED", roomId: cell.id, ...said });
    for (const link of this.hearers(cell, prev)) {
      link.send(closed);
    }
    this.listChanged(cell.room);
    this.deps.log(`[classic] room ${cell.id} closed (${reason})`);
  }

  private forget(cell: RoomCell): void {
    cell.timer.cancel();
    this.matches.forget(cell.id);
    this.cells.delete(cell.id);
  }

  private hearers(cell: RoomCell, prev: Room): ReadonlySet<ExtensionLink> {
    const people = new Set([...holders(prev), ...holders(cell.room)]);
    return new Set([...[...people].flatMap((playerId) => this.linksTo(playerId, cell.room)), ...this.audience.viewersOf(cell.id)]);
  }

  /** The person's connections that may be told of the room. */
  private linksTo(playerId: PlayerId, room: Pick<Room, "rules">): readonly ExtensionLink[] {
    return this.audience.linksOf(playerId).filter((link) => mayHear(link, room));
  }

  private isPresent(playerId: PlayerId, room: Room): boolean {
    return this.linksTo(playerId, room).length > 0;
  }

  /** All a connection joining the room is sent: the room, its table if a match is on or just over, and the chat so far. */
  private show(link: ExtensionLink, cell: RoomCell): void {
    this.sendRoom(link, cell);
    const room = cell.room;
    if (room.state !== "PLAYING" && room.state !== "RESULT" && room.state !== "LAST_RESULT") {
      return this.sendChat(link, cell);
    }
    const you = seatOfPlayer(room, this.audience.personAt(link).player.id);
    const table = this.matches.view(matchIdOf(room.id, room.matches), you);
    if (table !== undefined) {
      link.send(tableFrame(cell.id, this.deps.clock(), you, table));
    }
    this.sendChat(link, cell);
  }

  private sendChat(link: ExtensionLink, cell: RoomCell): void {
    const messages = cell.chat.history();
    if (messages.length > 0) {
      link.send(frame({ type: "CLASSIC_CHAT", roomId: cell.id, messages }));
    }
  }

  /** The table's frame to everyone in the room: each connection the one for its person's seat, made once per seat. */
  private tellTable(roomId: string, frameFor: (seat: Seat | null) => string): void {
    const cell = this.liveCell(roomId);
    if (cell === undefined) {
      return;
    }
    const room = cell.room as LiveRoom;
    const frames = new Map<Seat | null, string>();
    for (const link of this.hearers(cell, room)) {
      const seat = seatOfPlayer(room, this.audience.personAt(link).player.id);
      const made = frames.get(seat) ?? frameFor(seat);
      frames.set(seat, made);
      link.send(made);
    }
  }

  private say(cell: RoomCell, room: Room, link: ExtensionLink, person: Person, text: string): void {
    if (room.state === "CLOSED") {
      return;
    }
    const playerId = person.player.id;
    const at = seatOfPlayer(room, playerId);
    if (at === null && this.audience.viewingAt(link) !== cell.id) {
      return this.tell(playerId, "not_playing", room);
    }
    const posted = cell.chat.post(playerId, { name: person.profile.name, seat: at, publicKey: person.profile.publicKey }, text);
    if (!posted.ok) {
      return this.tell(playerId, CHAT_REFUSALS[posted.code], room);
    }
    this.spoken(cell, room, posted.message, at);
  }

  /** A line went into the room's chat: everyone in the room hears it, and a seated person at the table has acted (K7). */
  private spoken(cell: RoomCell, room: Room, line: classic.ClassicChatLine, at: Seat | null): void {
    const said = frame({ type: "CLASSIC_CHAT", roomId: cell.id, messages: [line] });
    for (const hearer of this.hearers(cell, room)) {
      hearer.send(said);
    }
    if (at !== null && room.state === "PLAYING") {
      this.matches.active(matchIdOf(room.id, room.matches), at);
    }
  }

  private answerReaction(cell: RoomCell, playerId: PlayerId, verdict: ReactionVerdict): void {
    if (!verdict.ok) {
      return this.tell(playerId, verdict.error, cell.room);
    }
    const { seat, reactionId } = verdict;
    const told = frame({ type: "CLASSIC_REACTION", roomId: cell.id, seat: seat as Seat, reactionId });
    for (const hearer of this.hearers(cell, cell.room)) {
      hearer.send(told);
    }
  }

  /** What the sender owns could not be read. Their turn is taken, so all they can do is wait for the next. */
  private unread(cell: RoomCell, error: unknown): ReactionVerdict {
    this.deps.log(`[classic] room ${cell.id}: a reaction failed (${failureKind(error)})`);
    return { ok: false, error: "reaction_rate_limited" };
  }

  private answerGift(cell: RoomCell, playerId: PlayerId, verdict: GiftVerdict): void {
    if (!verdict.ok) {
      return this.tell(playerId, giftRefusal(verdict.error), cell.room);
    }
    const told = frame({ type: "CLASSIC_GIFT", roomId: cell.id, ...verdict.gift });
    if (verdict.audience === "sender") {
      for (const link of this.linksTo(playerId, cell.room)) {
        link.send(told);
      }
      return;
    }
    for (const hearer of this.hearers(cell, cell.room)) {
      hearer.send(told);
      this.sendRoom(hearer, cell);
    }
  }

  /** The wallet did not say whether the gift was paid. The same request may be sent again: it finds out, and pays once. */
  private unpaid(cell: RoomCell, error: unknown): GiftVerdict {
    this.deps.log(`[classic] room ${cell.id}: a gift failed (${failureKind(error)})`);
    return { ok: false, error: "gift_rate_limited" };
  }

  /** The round's gifts are gone: whoever was shown them is sent the room without them. */
  private roundOver(roomId: string, round: number): void {
    const cell = this.liveCell(roomId);
    if (cell?.gifts?.roundOver(round) === true) {
      for (const link of this.hearers(cell, cell.room)) {
        this.sendRoom(link, cell);
      }
    }
  }

  private sendRoom(link: ExtensionLink, cell: RoomCell): void {
    const room = cell.room;
    if (room.state === "CLOSED") {
      return;
    }
    const you = seatOfPlayer(room, this.audience.personAt(link).player.id);
    link.send(frame({ type: "CLASSIC_ROOM", serverNow: this.deps.clock(), room: roomView(room, cell.profiles, (seat) => cell.gifts?.at(seat)), you }));
  }

  /** A refusal, to the person's connections that may hear of the room; one that is not opened has no `id`. */
  private tell(playerId: PlayerId, code: classic.ClassicRefusalCode, room: Pick<Room, "rules"> & { readonly id?: string }): void {
    const refused = frame({ type: "CLASSIC_ERROR", code, ...(room.id !== undefined ? { roomId: room.id } : {}) });
    for (const link of this.linksTo(playerId, room)) {
      link.send(refused);
    }
  }

  // ---- the list ----

  /** This server has rooms for All Fives, and the page knows the game. */
  private offersFives(link: ExtensionLink): boolean {
    return this.deps.fives === true && knowsFives(link);
  }

  /** The room changed: every list it stands in is due. */
  private listChanged(room: Room): void {
    for (const list of this.lists) {
      if ((list.fives || room.rules === "classic") && !list.due) {
        list.due = true;
        list.timer.schedule(this.deps.clock() + LIST_COALESCE_MS, () => this.sendList(list));
      }
    }
  }

  private sendList(list: RoomList): void {
    list.due = false;
    const sent = this.listFrame(list.fives);
    for (const link of this.audience.listeners()) {
      if (this.offersFives(link) === list.fives) {
        link.send(sent);
      }
    }
  }

  /** `fives`: with the rooms for All Fives, and with what a room may be opened for. */
  private listFrame(fives: boolean): string {
    const listed = this.open().filter(({ room }) => fives || room.rules === "classic");
    const rooms = [...listed].sort(listOrder).map((one) => roomSummary(one.room, one.profiles));
    const games = fives ? { games: ["classic", "fives"] as const } : {};
    return frame({ type: "CLASSIC_ROOMS", serverNow: this.deps.clock(), rooms, ...games });
  }

  /** The live room of that id, for a page that may hear of it: to any other it is not there. */
  private cellFor(link: ExtensionLink, roomId: string): RoomCell | undefined {
    const cell = this.liveCell(roomId);
    return cell !== undefined && mayHear(link, cell.room) ? cell : undefined;
  }

  private liveCell(roomId: string): RoomCell | undefined {
    const cell = this.cells.get(roomId);
    return cell?.room.state === "CLOSED" ? undefined : cell;
  }

  /** The room the connection's person sits in, if the connection may hear of it. */
  private seatedCell(link: ExtensionLink, playerId: PlayerId): RoomCell | undefined {
    const roomId = this.index.seatOf(playerId);
    const cell = roomId === undefined ? undefined : this.cells.get(roomId);
    return cell !== undefined && mayHear(link, cell.room) ? cell : undefined;
  }
}
