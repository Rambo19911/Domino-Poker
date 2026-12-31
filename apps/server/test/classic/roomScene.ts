import { createRoom, roomStep, type RegisteredPlayer } from "../../src/classic/roomStep.js";
import type { CloseReason, Player, Room, Seat } from "../../src/classic/room.js";
import type { Command, Effect, RoomEvent } from "../../src/classic/roomEvents.js";

/**
 * A room driven the way the shell drives it: every step goes through
 * `roomStep`, with the clock moved by hand. Rooms in a later state are reached
 * by playing the earlier ones, never built by hand.
 */

export const ROOM_ID = "room-1";
export const FEE = 50;
export const T0 = 1_000_000;

export const OWNER: RegisteredPlayer = { id: "owner", registered: true };
export const ANNA: Player = { id: "anna", registered: true };
export const BEN: Player = { id: "ben", registered: true };
export const CARL: Player = { id: "carl", registered: true };
export const DORA: Player = { id: "dora", registered: true };
export const GUEST: Player = { id: "guest-1", registered: false };

export class Scene {
  room: Room;
  now: number;
  effects: readonly Effect[];

  private constructor(fee: number) {
    this.now = T0;
    const step = createRoom({ id: ROOM_ID, rules: "classic", owner: OWNER, target: 100, fee }, T0);
    this.room = step.room;
    this.effects = step.effects;
  }

  /** The owner has created the room and, in a paid room, paid. */
  static waiting(fee = FEE): Scene {
    const scene = new Scene(fee);
    if (fee > 0) {
      scene.settle(scene.entryAt(0));
    }
    return scene;
  }

  /** Just created: in a paid room the owner's fee is still being debited. */
  static created(fee = FEE): Scene {
    return new Scene(fee);
  }

  /** Owner, Anna, Ben and Carl seated and paid: the countdown runs. */
  static countdown(fee = FEE): Scene {
    const scene = Scene.waiting(fee);
    scene.seat(ANNA, 1).seat(BEN, 2).seat(CARL, 3);
    return scene;
  }

  static playing(fee = FEE): Scene {
    const scene = Scene.countdown(fee);
    return scene.after(10_000).timer();
  }

  /** The match ended with seat 0 first, then 1, 2, 3. */
  static result(fee = FEE): Scene {
    const scene = Scene.playing(fee);
    return scene.end([0, 1, 2, 3]);
  }

  /** The owner left the match, which then ended with seat 0 (their bot's) first, then 1, 2, 3 (J14). */
  static lastResult(fee = FEE): Scene {
    const scene = Scene.playing(fee);
    return scene.leave(OWNER).end([0, 1, 2, 3]);
  }

  /** "Play again" pressed with everyone staying, and every new fee paid. */
  static rematch(fee = FEE): Scene {
    const scene = Scene.result(fee);
    scene.playAgain();
    for (const entryId of scene.debited()) {
      scene.settle(entryId);
    }
    return scene;
  }

  step(event: RoomEvent): this {
    const step = roomStep(this.room, event, this.now);
    this.room = step.room;
    this.effects = step.effects;
    return this;
  }

  after(ms: number): this {
    this.now += ms;
    return this;
  }

  command(player: Player, command: Command): this {
    return this.step({ type: "COMMAND", player, command });
  }

  sit(player: Player, seat: Seat): this {
    return this.command(player, { type: "SIT", seat });
  }

  /** Sits and, in a paid room, settles the debit. */
  seat(player: Player, seat: Seat): this {
    this.sit(player, seat);
    for (const entryId of this.debited()) {
      this.settle(entryId);
    }
    return this;
  }

  addBot(seat: Seat, by: Player = OWNER): this {
    return this.command(by, { type: "ADD_BOT", seat });
  }

  removeBot(seat: Seat, by: Player = OWNER): this {
    return this.command(by, { type: "REMOVE_BOT", seat });
  }

  leave(player: Player): this {
    return this.command(player, { type: "LEAVE" });
  }

  playAgain(by: Player = OWNER): this {
    return this.command(by, { type: "PLAY_AGAIN" });
  }

  disconnect(player: Player): this {
    return this.step({ type: "DISCONNECT", playerId: player.id });
  }

  reconnect(player: Player): this {
    return this.step({ type: "RECONNECT", playerId: player.id });
  }

  settle(entryId: string, ok = true): this {
    return this.step({ type: "ENTRY_SETTLED", entryId, ok });
  }

  timer(): this {
    return this.step({ type: "TIMER" });
  }

  end(standings: readonly Seat[], matchId = this.matchId(), deleted: readonly string[] = []): this {
    return this.step({ type: "MATCH_ENDED", matchId, standings, deleted });
  }

  close(reason: Extract<CloseReason, "maintenance" | "admin">): this {
    return this.step({ type: "CLOSE", reason });
  }

  /** The entry id of the fee at `seat`, as the room holds it now. */
  entryAt(seat: Seat): string {
    const at = this.room.state === "CLOSED" ? undefined : this.room.seats[seat];
    if (at && "entryId" in at) {
      return at.entryId;
    }
    throw new Error(`Seat ${seat} holds no entry in ${this.room.state}.`);
  }

  matchId(): string {
    return `${ROOM_ID}:m${this.room.matches}`;
  }

  /** The entry ids the last step asked to debit. */
  debited(): readonly string[] {
    return this.effects.flatMap((effect) => (effect.kind === "debit" ? [effect.entryId] : []));
  }

  kinds(): readonly string[] {
    return this.effects.map((effect) => effect.kind);
  }

  seatKinds(): readonly string[] {
    return this.room.state === "CLOSED" ? [] : this.room.seats.map((seat) => seat.kind);
  }
}
