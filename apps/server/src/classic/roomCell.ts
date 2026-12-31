import type { classic } from "@domino-poker/shared";

import type { TableChat } from "../chat/tableChat.js";
import { failureKind } from "../cup/failureKind.js";
import type { TableGifts } from "../reactions/TableGifts.js";
import type { TableReactions } from "../reactions/TableReactions.js";
import type { TurnTimerScheduler } from "../timers/TurnTimerScheduler.js";
import type { Action } from "./classicPlan.js";
import type { Profile } from "./classicView.js";
import type { MatchSeat, OpenSeat, PlayerId, ResultSeat, Room } from "./room.js";

/**
 * One live room in the shell: its state and the one queue that changes it
 * (design 07, "vienīgais rakstītājs"). The state has no setter. A change is a
 * task in the queue: it decides the next state from the current one, then the
 * cell carries out the change's actions, all of them, before the next task
 * starts. So two events of one room never interleave, and a money step of one
 * change always lands before any step of the next.
 */

/** What one task decided: the room's next state and what to do about it. `undefined`: nothing happens. */
export interface Turn {
  readonly next: Room;
  readonly actions: readonly Action[];
}

export type CarryOut = (cell: RoomCell, prev: Room, actions: readonly Action[]) => Promise<void>;

export class RoomCell {
  /** Whoever sat here as others are shown them, for the views: kept, since the owner and a person whose connection is lost are shown too. */
  readonly profiles = new Map<PlayerId, Profile>();
  /** The fees each match banked when it began: what a settlement or a cancel did not pay or refund was forfeited. */
  readonly matchEntries = new Map<string, readonly string[]>();
  /** The gifts of its match, or its last one: beside the room's state too, a new one with each match. */
  gifts: TableGifts | undefined;
  #room: Room;
  #tail: Promise<void> = Promise.resolve();

  constructor(
    readonly createdAt: number,
    room: Room,
    /** The room's one timer (05: `timer{at}`). */
    readonly timer: TurnTimerScheduler,
    /** The room's one chat (J6): it lives as long as the room. */
    readonly chat: TableChat<classic.ClassicChatLine["author"]>,
    /** The reactions to its matches: as the chat, no part of the room's state. */
    readonly reactions: TableReactions,
    private readonly carryOut: CarryOut,
    private readonly log: (line: string) => void
  ) {
    this.#room = room;
  }

  get id(): string {
    return this.#room.id;
  }

  get room(): Room {
    return this.#room;
  }

  /** Settles once every task queued so far is done. */
  get idle(): Promise<void> {
    return this.#tail;
  }

  /** Queues a change. Tasks run one at a time, in the order they were queued; one that has to ask first is waited for. */
  enqueue(decide: (room: Room) => Turn | undefined | Promise<Turn | undefined>): void {
    this.#tail = this.#tail.then(async () => {
      const prev = this.#room;
      const turn = await decide(prev);
      if (turn === undefined) {
        return;
      }
      this.#room = turn.next;
      await this.carryOut(this, prev, turn.actions);
    }).catch((error: unknown) => this.log(`[classic] room ${this.id}: a change failed (${failureKind(error)})`));
  }
}

/**
 * Which room each person sits in and which room each account owns (J19: one
 * Classic seat per person; 07: one open room per account). Derived from the
 * rooms' states and written in one place, `sync`, as each change is decided.
 */
export class RoomIndex {
  private readonly seats = new Map<PlayerId, string>();
  private readonly owners = new Map<PlayerId, string>();

  seatOf(playerId: PlayerId): string | undefined {
    return this.seats.get(playerId);
  }

  ownedBy(playerId: PlayerId): string | undefined {
    return this.owners.get(playerId);
  }

  sync(prev: Room | undefined, next: Room): void {
    for (const playerId of holders(prev)) {
      if (this.seats.get(playerId) === next.id) {
        this.seats.delete(playerId);
      }
    }
    for (const playerId of holders(next)) {
      this.seats.set(playerId, next.id);
    }
    if (prev !== undefined && this.owners.get(prev.owner) === next.id) {
      this.owners.delete(prev.owner);
    }
    // Nothing can follow a last result, and its owner has left: they may open another room beside it.
    if (next.state !== "CLOSED" && next.state !== "LAST_RESULT") {
      this.owners.set(next.owner, next.id);
    }
  }
}

/** Whoever holds a seat: reserved, taken, in the match or after it. */
export function holders(room: Room | undefined): readonly PlayerId[] {
  if (room === undefined || room.state === "CLOSED") {
    return [];
  }
  const seats: readonly (OpenSeat | MatchSeat | ResultSeat)[] = room.seats;
  return seats.flatMap((seat) => ("player" in seat ? [seat.player.id] : []));
}
