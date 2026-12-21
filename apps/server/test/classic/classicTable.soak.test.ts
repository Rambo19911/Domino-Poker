import { CLASSIC_CONFIG, legalPlays, type Seat } from "@domino-poker/core/classic";
import { describe, expect, it } from "vitest";

import { type Client, ClassicWorld } from "./classicWorld.js";

/**
 * Many seeded matches through the real shell (04, row 6c, the soak): people
 * who play well, badly, late, twice, not at all, who drop, come back and
 * leave, at random but replayably. Whatever they do, every match ends, the
 * money balances, everything the table did reached the one watching, and no
 * seat changed hands but by its person's own leave.
 */

const MATCHES = 40;
const FEE = 100;
const TARGET = 50;
const NAMES = ["p0", "p1", "p2", "p3"];

/** A small seeded random source (mulberry32): the same seed, the same people. */
function randomOf(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** What the soak saw happen, so it can show it tried every kind of person. */
const seen = new Map<string, number>();
const saw = (what: string, times = 1): void => {
  seen.set(what, (seen.get(what) ?? 0) + times);
};

interface Person {
  readonly name: string;
  readonly seat: Seat;
  client: Client;
  connected: boolean;
  left: boolean;
}

/** One person's next action on their own table, as random as people are. */
function act(person: Person, roomId: string, random: () => number): boolean {
  const frame = person.client.table();
  if (frame === undefined || frame.table.phase.kind !== "playing") return false;
  const { phase, turnId } = frame.table;
  const hand = phase.hand ?? [];
  const legal = legalPlays(hand, phase.line);
  const roll = random();
  if (roll < 0.5 && phase.turn === person.seat && legal.length > 0) {
    const play = legal[Math.floor(random() * legal.length)]!;
    person.client.play(roomId, turnId, play.tile, play.end);
    if (random() < 0.2) person.client.play(roomId, turnId, play.tile, play.end);
    return true;
  }
  if (roll < 0.56 && hand.length > 0) {
    // Out of turn, an old turn, or a tile that does not fit: refused, never applied.
    person.client.play(roomId, turnId - Math.floor(random() * 2), hand[0]!, random() < 0.5 ? "left" : "right");
    return true;
  }
  if (roll < 0.58) {
    person.client.chat(roomId, "gg");
    return true;
  }
  return false;
}

async function churn(world: ClassicWorld, person: Person, roomId: string, random: () => number): Promise<void> {
  const roll = random();
  if (person.connected && roll < 0.004) {
    person.client.leave(roomId);
    person.left = true;
  } else if (person.connected && roll < 0.02) {
    person.client.drop();
    person.connected = false;
  } else if (!person.connected && roll < 0.1) {
    person.client = await world.connect(person.name, { inPlaceOf: person.client });
    person.connected = true;
    saw("came back");
  }
}

async function soak(seed: number): Promise<void> {
  const random = randomOf(seed);
  const world = new ClassicWorld({ tables: "live", seeds: () => `soak-${seed}` });
  const humans = 1 + Math.floor(random() * 4);
  const clients = await world.connectAll(NAMES.slice(0, humans));
  const [watcher] = await world.connectAll(["watcher"]);
  const roomId = await world.roomOf(clients[0]!, FEE, TARGET);
  for (const seat of [1, 2, 3] as const) {
    if (seat < humans) clients[seat]!.sit(roomId, seat);
    else clients[0]!.say({ type: "CLASSIC_ADD_BOT", roomId, seat });
  }
  watcher!.view(roomId);
  await world.settle();
  await world.advance(CLASSIC_CONFIG.countdownMs);
  expect(watcher!.room()!.room.state, `seed ${seed}`).toBe("PLAYING");
  const people: Person[] = clients.map((client, seat) => ({ name: NAMES[seat]!, seat: seat as Seat, client, connected: true, left: false }));
  // Until the room has settled or cancelled its match: a room nobody is left in closes with it, and forgets its table.
  const done = (): boolean => world.memory.settled.length + world.memory.cancelled.length > 0;

  for (let steps = 0; !done(); steps += 1) {
    if (steps > 20_000) throw new Error(`seed ${seed}: the match did not end`);
    const active = people.filter((person) => !person.left);
    for (const person of active) await churn(world, person, roomId, random);
    const acted = active.filter((person) => person.connected).map((person) => act(person, roomId, random));
    await world.settle();
    if (!acted.includes(true)) {
      const next = world.clock.nextFireAt();
      if (next === undefined) throw new Error(`seed ${seed}: nothing left to happen`);
      world.clock.advance(Math.max(0, next - world.clock.now()));
      await world.settle();
    }
  }
  await world.settle();

  // The match ended and was settled once; the money balances.
  expect(world.memory.settled, `seed ${seed}`).toHaveLength(1);
  expect(world.memory.cancelled).toHaveLength(0);
  // Nothing anyone did made a change of the room fail.
  expect(world.logged.filter((line) => line.includes("failed")), `seed ${seed}`).toEqual([]);
  const fees = humans * FEE;
  expect(world.memory.balanced(), `seed ${seed}`).toEqual({ fees, out: fees });
  const record = world.memory.settled[0]!.record!;

  // The one watching was told every move the table made, and ends where the table ended.
  const told = watcher!.tables().flatMap((frame) => (frame.type === "CLASSIC_EVENT" ? frame.events : []));
  const moves = record.moves.filter((move) => move.type !== "NEXT_ROUND").length;
  expect(told.filter((event) => event.type === "PLAYED" && event.source !== "opening").length, `seed ${seed}`).toBe(moves);
  expect(watcher!.table()!.table.phase.kind).toBe("matchOver");
  expect(watcher!.table()!.table.totals).toEqual(record.seats.map((seat) => seat.points));

  // No seat changed hands but by its person's leave; one gone at the end is absent, never a leaver.
  for (const person of people) {
    const result = record.seats[person.seat]!;
    const outcome = person.left ? "left" : person.connected ? "finished" : "absent";
    saw(outcome);
    for (const code of person.client.errors()) saw(code);
    expect("outcome" in result && result.outcome, `seed ${seed} ${person.name}`).toBe(outcome);
  }
  const leaverSeats = watcher!
    .classic()
    .flatMap((frame) => (frame.type === "CLASSIC_ROOM" ? frame.room.seats.flatMap((seat, at) => (seat.kind === "leaverBot" ? [at] : [])) : []));
  saw("timeout", told.filter((event) => event.type === "PLAYED" && event.source === "timeout").length);
  saw("player", told.filter((event) => event.type === "PLAYED" && event.source === "player").length);
  saw(world.memory.settled[0]!.payouts.length === 0 ? "nobody paid" : "paid");
  expect(new Set(leaverSeats), `seed ${seed}`).toEqual(new Set(people.filter((person) => person.left).map((person) => person.seat)));
}

describe("the soak: many seeded matches, people at random (04, row 6c)", () => {
  it(`${MATCHES} matches all end, balance, are told in full and take no seat without a leave`, async () => {
    for (let seed = 1; seed <= MATCHES; seed += 1) await soak(seed);
    // It tried every kind of person and every refusal, not only the easy path.
    for (const what of ["finished", "left", "absent", "came back", "timeout", "player", "paid", "nobody paid", "stale_turn", "not_your_turn", "illegal_play"]) {
      expect(seen.get(what) ?? 0, what).toBeGreaterThan(0);
    }
  }, 600_000);
});
