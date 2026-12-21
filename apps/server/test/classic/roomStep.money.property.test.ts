import { createSeededRng } from "@domino-poker/core/multiplayer";
import { describe, expect, it } from "vitest";

import type { Player, Room, Seat } from "../../src/classic/room.js";
import type { Effect, RoomEvent } from "../../src/classic/roomEvents.js";
import { createRoom, roomStep } from "../../src/classic/roomStep.js";

/**
 * Money over random lives of a room (design 07, "Nauda"). Each seed plays a
 * room through a few hundred random events, with debits that settle late,
 * fail, or settle twice, then closes it and settles whatever is left. A book
 * plays the ledger and the hold rows, and every effect is checked against it:
 *
 * - every fee taken is refunded, or ends in a pot (forfeited or paid);
 * - every pot is paid out and burned to the coin (or refunded, if cancelled);
 * - a fee is refunded at most once, never before it was taken, never after
 *   it was forfeited or paid;
 * - entry ids are unique per (room, seat, taking); payout refs unique;
 * - the result a room shows of a match is exactly what the match paid: each
 *   seat's share is its payout, the rest of the pot is what burned;
 * - after every step the seats and the book agree: a reserved seat is a debit
 *   in flight, a taken seat a held fee, a human in a match a banked fee, and
 *   no debit in flight or held fee is anywhere else.
 *
 * A failure names its seed and the last events, so it can be replayed.
 */

const SEEDS = 400;
const STEPS = 250;
const ROOM_ID = "r";

const OWNER = { id: "owner", registered: true } as const;
const PLAYERS: readonly Player[] = [
  OWNER,
  { id: "anna", registered: true },
  { id: "ben", registered: true },
  { id: "carl", registered: true },
  { id: "dora", registered: true },
  { id: "guest", registered: false }
];
const TICKS = [0, 1, 999, 1_000, 5_000, 10_000, 10_000, 20_000, 20_000, 30_000, 60 * 60_000];

type Debit = { readonly userId: string; readonly amount: number; status: "pending" | "ok" | "failed" };
type HoldState = "held" | "banked" | "refunded" | "forfeited" | "paid";
type Match = { readonly pot: number; readonly entries: readonly string[]; paid: number; burned: number; refunded: number; ended: "no" | "ended" | "cancelled" };

class Book {
  readonly debits = new Map<string, Debit>();
  readonly holds = new Map<string, HoldState>();
  readonly matches = new Map<string, Match>();
  readonly refs = new Set<string>();
  current: string | undefined;
  refunds = 0;
  payouts = 0;
  burned = 0;
  forgotten = 0;

  constructor(readonly fee: number) {}

  settled(entryId: string, ok: boolean): void {
    const debit = this.debits.get(entryId);
    if (debit?.status === "pending") {
      debit.status = ok ? "ok" : "failed";
      if (ok) {
        this.holds.set(entryId, "held");
      }
    }
  }

  apply(effect: Effect): void {
    switch (effect.kind) {
      case "debit":
        expect(this.debits.has(effect.entryId), `entry id reused: ${effect.entryId}`).toBe(false);
        expect(effect.amount).toBe(this.fee);
        expect(this.fee).toBeGreaterThan(0);
        this.debits.set(effect.entryId, { userId: effect.userId, amount: effect.amount, status: "pending" });
        return;
      case "refund":
        this.move(effect.entryId, ["held", "banked"], "refunded");
        expect(effect.amount).toBe(this.fee);
        expect(effect.userId).toBe(this.debits.get(effect.entryId)?.userId);
        this.refunds += effect.amount;
        this.inMatch(effect.entryId, (match) => (match.refunded += effect.amount));
        return;
      case "bank":
        expect(this.matches.has(effect.matchId), `match id reused: ${effect.matchId}`).toBe(false);
        expect(effect.pot).toBe(this.fee * effect.entryIds.length);
        effect.entryIds.forEach((entryId) => this.move(entryId, ["held"], "banked"));
        this.matches.set(effect.matchId, { pot: effect.pot, entries: effect.entryIds, paid: 0, burned: 0, refunded: 0, ended: "no" });
        return;
      case "forfeit":
        this.move(effect.entryId, ["banked"], "forfeited");
        return;
      case "settleBank":
        effect.entryIds.forEach((entryId) => this.move(entryId, ["banked"], "paid"));
        return;
      case "payout":
        expect(this.refs.has(effect.ref), `payout ref reused: ${effect.ref}`).toBe(false);
        this.refs.add(effect.ref);
        expect(effect.amount).toBeGreaterThan(0);
        this.match(effect.matchId).paid += effect.amount;
        this.payouts += effect.amount;
        return;
      case "burn":
        expect(effect.amount).toBeGreaterThan(0);
        this.match(effect.matchId).burned += effect.amount;
        this.burned += effect.amount;
        return;
      case "startMatch":
        this.current = effect.matchId;
        return;
      case "cancelMatch":
        this.end(effect.matchId, "cancelled");
        return;
      case "forget":
        this.forgotten += 1;
        return;
      default:
        return;
    }
  }

  /** A match's money is final once its room moves past it: ended, cancelled, or closed. */
  end(matchId: string, how: "ended" | "cancelled"): void {
    const match = this.matches.get(matchId);
    if (match !== undefined) {
      match.ended = how;
    }
  }

  private match(matchId: string): Match {
    const match = this.matches.get(matchId);
    expect(match, `no pot for ${matchId}`).toBeDefined();
    return match as Match;
  }

  private inMatch(entryId: string, touch: (match: Match) => void): void {
    for (const match of this.matches.values()) {
      if (match.entries.includes(entryId)) {
        touch(match);
      }
    }
  }

  private move(entryId: string, from: readonly HoldState[], to: HoldState): void {
    const state = this.holds.get(entryId);
    expect(state !== undefined && from.includes(state), `${entryId}: ${state ?? "never taken"} -> ${to}`).toBe(true);
    this.holds.set(entryId, to);
  }

  /** The seats and the book agree after every step. */
  agrees(room: Room): void {
    const onSeats = new Map<string, HoldState | "pending">();
    if (room.state !== "CLOSED") {
      for (const seat of room.seats) {
        if (seat.kind === "reserved") onSeats.set(seat.entryId, "pending");
        if (seat.kind === "taken" && this.fee > 0) onSeats.set(seat.entryId, "held");
        if (seat.kind === "human" && this.fee > 0) onSeats.set(seat.entryId, "banked");
      }
    }
    for (const abandoned of room.abandoned) {
      expect(onSeats.has(abandoned.entryId)).toBe(false);
      onSeats.set(abandoned.entryId, "pending");
    }
    const inBook = new Map<string, HoldState | "pending">();
    for (const [entryId, debit] of this.debits) {
      if (debit.status === "pending") inBook.set(entryId, "pending");
    }
    for (const [entryId, state] of this.holds) {
      if (state === "held" || state === "banked") inBook.set(entryId, state);
    }
    expect(onSeats).toEqual(inBook);
  }

  /** The room is gone: everything it took is accounted for, to the coin. */
  balances(): void {
    const taken = [...this.debits.values()].filter((debit) => debit.status === "ok").reduce((sum, debit) => sum + debit.amount, 0);
    const toPots = [...this.holds.values()].filter((state) => state === "forfeited" || state === "paid").length * this.fee;
    expect([...this.holds.values()].filter((state) => state === "held" || state === "banked")).toEqual([]);
    expect(taken).toBe(this.refunds + toPots);
    expect(taken).toBe(this.refunds + this.payouts + this.burned);
    for (const [matchId, match] of this.matches) {
      const out = match.ended === "cancelled" ? match.refunded + match.burned : match.paid + match.burned;
      expect(out, `pot of ${matchId}`).toBe(match.pot);
    }
    expect(this.forgotten).toBe(1);
  }
}

function permutation(rng: () => number): readonly Seat[] {
  const seats: Seat[] = [0, 1, 2, 3];
  for (let i = seats.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [seats[i], seats[j]] = [seats[j] as Seat, seats[i] as Seat];
  }
  return seats;
}

function randomEvent(rng: () => number, room: Room, book: Book): RoomEvent {
  const pick = <T>(items: readonly T[]): T => items[Math.floor(rng() * items.length)] as T;
  const seat = pick<Seat>([0, 1, 2, 3]);
  const player = pick(PLAYERS);
  const other = pick(PLAYERS.slice(1));
  const pending = [...book.debits].filter(([, debit]) => debit.status === "pending").map(([entryId]) => entryId);
  const settledOnce = [...book.debits].filter(([, debit]) => debit.status !== "pending");
  const roll = rng();
  if (pending.length > 0 && roll < 0.35) return { type: "ENTRY_SETTLED", entryId: pick(pending), ok: rng() < 0.85 };
  if (settledOnce.length > 0 && roll < 0.38) {
    const [entryId, debit] = pick(settledOnce);
    return { type: "ENTRY_SETTLED", entryId, ok: debit.status === "ok" };
  }
  if (room.state === "PLAYING" && roll < 0.6) return { type: "MATCH_ENDED", matchId: rng() < 0.9 ? (book.current ?? "") : `${ROOM_ID}:m0`, standings: permutation(rng) };
  if (room.state === "RESULT" && roll < 0.6) return { type: "COMMAND", player: OWNER, command: { type: "PLAY_AGAIN" } };
  if (roll < 0.6) return { type: "COMMAND", player, command: { type: "SIT", seat } };
  if (roll < 0.68) return { type: "COMMAND", player: OWNER, command: { type: "ADD_BOT", seat } };
  if (roll < 0.7) return { type: "COMMAND", player: OWNER, command: { type: "REMOVE_BOT", seat } };
  if (roll < 0.74) return { type: "COMMAND", player: rng() < 0.05 ? OWNER : other, command: { type: "LEAVE" } };
  if (roll < 0.77) return { type: "DISCONNECT", playerId: rng() < 0.1 ? OWNER.id : other.id };
  if (roll < 0.8) return { type: "RECONNECT", playerId: player.id };
  if (roll < 0.803) return { type: "CLOSE", reason: rng() < 0.5 ? "admin" : "maintenance" };
  if (roll < 0.81) return { type: "COMMAND", player, command: { type: "PLAY_AGAIN" } };
  return { type: "TIMER" };
}

/** The payout a room shows after its match is the payouts and the burn of the step that ended it, seat by seat, and adds up to the pot. */
function resultShowsWhatWasPaid(before: Room, room: Room, effects: readonly Effect[]): void {
  if (before.state !== "PLAYING" || (room.state !== "RESULT" && room.state !== "LAST_RESULT")) {
    return;
  }
  const paid = ([0, 1, 2, 3] as const).map((seat) => effects.flatMap((effect) => (effect.kind === "payout" && effect.ref.endsWith(`:${seat}`) ? [effect.amount] : [])).reduce((sum, amount) => sum + amount, 0));
  const burned = effects.flatMap((effect) => (effect.kind === "burn" ? [effect.amount] : [])).reduce((sum, amount) => sum + amount, 0);
  // Coins are at stake exactly in a room with a fee: its result always has a payout, a free room's never.
  expect(before.pot === 0).toBe(before.fee === 0);
  if (before.pot === 0) {
    expect(room.payout).toBeNull();
    return;
  }
  expect(room.payout).toEqual({ shares: paid, burned });
  expect(paid.reduce((sum, amount) => sum + amount, 0) + burned).toBe(before.pot);
}

/** No player holds two seats; a guest never sits in a paid room; the owner is seated outside a match; a last result has no owner and someone to see it. */
function seatsAreLegal(room: Room): void {
  if (room.state === "CLOSED") {
    return;
  }
  const ids = room.seats.flatMap((seat) => ("player" in seat ? [seat.player] : []));
  expect(new Set(ids.map((player) => player.id)).size).toBe(ids.length);
  expect(room.fee === 0 || ids.every((player) => player.registered)).toBe(true);
  if (room.state === "LAST_RESULT") {
    expect(ids.map((player) => player.id)).not.toContain(room.owner);
    expect(room.seats.map((seat) => seat.kind)).toContain("seated");
  } else if (room.state !== "PLAYING") {
    expect(ids.map((player) => player.id)).toContain(room.owner);
  }
}

function live(seed: number, seen = new Set<string>()): void {
  const rng = createSeededRng(`classic-room-money-${seed}`);
  const fee = [0, 1, 7, 50, 333][seed % 5] as number;
  const book = new Book(fee);
  let now = 1_000_000;
  const trail: string[] = [];
  const created = createRoom({ id: ROOM_ID, owner: OWNER, target: 100, fee }, now);
  let room: Room = created.room;
  created.effects.forEach((effect) => book.apply(effect));

  const run = (event: RoomEvent): void => {
    trail.push(JSON.stringify(event));
    if (event.type === "ENTRY_SETTLED") {
      book.settled(event.entryId, event.ok);
    }
    const before = room;
    const step = roomStep(room, event, now);
    room = step.room;
    step.effects.forEach((effect) => book.apply(effect));
    step.effects.forEach((effect) => seen.add(effect.kind));
    seen.add(room.state);
    const cancelled = step.effects.some((effect) => effect.kind === "cancelMatch");
    if (before.state === "PLAYING" && room.state !== "PLAYING" && !cancelled && book.current !== undefined) {
      book.end(book.current, "ended");
    }
    seatsAreLegal(room);
    resultShowsWhatWasPaid(before, room, step.effects);
    book.agrees(room);
  };

  const current = (): Room => room;
  try {
    for (let i = 0; i < STEPS && current().state !== "CLOSED"; i += 1) {
      const event = randomEvent(rng, current(), book);
      if (event.type === "TIMER") {
        now += TICKS[Math.floor(rng() * TICKS.length)] as number;
      }
      run(event);
    }
    run({ type: "CLOSE", reason: "admin" });
    for (const [entryId, debit] of [...book.debits]) {
      if (debit.status === "pending") {
        run({ type: "ENTRY_SETTLED", entryId, ok: rng() < 0.8 });
      }
    }
    expect(current().state).toBe("CLOSED");
    expect(current().abandoned).toEqual([]);
    book.balances();
  } catch (error) {
    throw new Error(`seed ${seed} failed after:\n${trail.slice(-12).join("\n")}\n${String(error)}`, { cause: error });
  }
}

describe("room money over seeded random lives", () => {
  it(`${SEEDS} seeds × ${STEPS} events: every coin accounted for, no double or late refund, unique keys`, () => {
    for (let seed = 0; seed < SEEDS; seed += 1) {
      live(seed);
    }
  });

  it("the random lives reach every state and every money effect", () => {
    const seen = new Set<string>();
    for (let seed = 0; seed < SEEDS; seed += 1) {
      live(seed, seen);
    }
    expect([...seen]).toEqual(
      expect.arrayContaining(["WAITING", "COUNTDOWN", "PLAYING", "RESULT", "LAST_RESULT", "REMATCH", "CLOSED", "debit", "refund", "bank", "forfeit", "settleBank", "payout", "burn", "cancelMatch", "botTakesOver", "autopilot"])
    );
  });
});
