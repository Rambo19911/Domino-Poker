import { applyCommand, fives, startMatch, type Seat } from "@domino-poker/core/classic";
import { createDealRng } from "@domino-poker/core/multiplayer";
import { expect, it } from "vitest";

import { lightningSeed } from "../../src/store/lightning.js";
import { type Client, ClassicWorld, START_COINS } from "./classicWorld.js";

/**
 * Many seeded evenings of All Fives through the real rooms and tables: people
 * who play at random, late, twice or wrongly, who drop, come back and leave,
 * who play again, and a server that closes in the middle. After each: every
 * coin is accounted for, and nobody was sent more of a hand than their own.
 */

const EVENINGS = 40;
const NAMES = ["p0", "p1", "p2", "p3"];
const TARGET = 50;

/** What the evenings saw happen, so that they can show they tried it all. */
const seen = new Set<string>();

interface Person {
  readonly name: string;
  readonly seat: Seat;
  client: Client;
  here: boolean;
  left: boolean;
}

type Random = () => number;
const oneOf = <T>(items: readonly T[], random: Random): T => items[Math.floor(random() * items.length)]!;

/** Something the person does at their own table, if anything: mostly a legal play, sometimes one that is refused. */
function act({ client, seat }: Person, roomId: string, random: Random): boolean {
  const frame = client.fivesTable();
  if (frame?.table.phase.kind !== "playing") return false;
  const { phase, turnId } = frame.table;
  const hand = phase.hand!;
  const legal = phase.turn === seat ? fives.legalPlays(hand, phase.laid) : [];
  const roll = random();
  if (roll < 0.6 && legal.length > 0) {
    const { tile, end } = oneOf(legal, random);
    client.play(roomId, turnId, tile, end);
    if (random() < 0.2) client.play(roomId, turnId, tile, end);
    return true;
  }
  if (roll > 0.95 && hand.length > 0) {
    client.play(roomId, turnId - Number(random() < 0.3), oneOf(hand, random), oneOf(["left", "right", "up", "down"] as const, random));
    return true;
  }
  return false;
}

async function churn(world: ClassicWorld, person: Person, roomId: string, random: Random): Promise<void> {
  const roll = random();
  if (person.here && roll < 0.004) {
    person.client.leave(roomId);
    person.left = true;
  } else if (person.here && roll < 0.02) {
    person.client.drop();
    person.here = false;
  } else if (!person.here && roll < 0.1) {
    person.client = await world.connect(person.name, { inPlaceOf: person.client, fives: true });
    person.here = true;
    seen.add("came back");
  }
}

/** Plays the match that is on until it is settled, or until `cut` says that the server closes. */
async function playMatch(world: ClassicWorld, people: readonly Person[], roomId: string, random: Random, cut: () => boolean): Promise<void> {
  const settled = world.memory.settled.length;
  for (let steps = 0; world.memory.settled.length === settled; steps += 1) {
    if (steps > 20_000) throw new Error("the match did not end");
    if (cut()) return world.rooms.stop();
    for (const person of people) if (!person.left) await churn(world, person, roomId, random);
    const acted = people.filter((person) => person.here && !person.left).map((person) => act(person, roomId, random));
    await world.settle();
    if (!acted.includes(true)) {
      world.clock.advance(Math.max(0, world.clock.nextFireAt()! - world.clock.now()));
      await world.settle();
    }
  }
  const { record } = world.memory.settled.at(-1)!;
  for (const { seat, left, here } of people) {
    const outcome = left ? "left" : here ? "finished" : "absent";
    seen.add(outcome);
    expect(record!.seats[seat]).toMatchObject({ outcome });
  }
}

/** Every coin of every match: what its people paid is what it paid out, burned and gave back. */
function expectBalanced(world: ClassicWorld, fee: number, names: readonly string[]): void {
  const { memory } = world;
  expect(memory.begun.length).toBe(memory.settled.length + memory.cancelled.length);
  for (const { matchId, rules, pot, entryIds } of memory.begun) {
    expect([rules, pot]).toEqual(["fives", fee * entryIds.length]);
    const settled = memory.settled.filter((one) => one.matchId === matchId);
    const cancelled = memory.cancelled.filter((one) => one.matchId === matchId);
    expect(settled.length + cancelled.length).toBe(1);
    const refunds = [...memory.ledger].filter(([key]) => key.startsWith("classic_refund|") && entryIds.some((id) => key.endsWith(`|${id}`)));
    const paid = settled.flatMap(({ payouts }) => payouts).reduce((sum, { amount }) => sum + amount, 0);
    const burned = [...settled, ...cancelled].reduce((sum, one) => sum + one.burned, 0);
    expect(paid + burned + refunds.reduce((sum, [, delta]) => sum + delta, 0)).toBe(pot);
    // Only a match cut short gives fees back, each that was not lost by leaving, once.
    expect(refunds).toHaveLength(cancelled.reduce((sum, { forfeited }) => sum + entryIds.length - forfeited.length, 0));
    seen.add(cancelled.length > 0 ? "cut short" : paid > 0 ? "paid" : "all burned");
  }
  const { fees, out } = memory.balanced();
  expect(out).toBe(fees);
  const burned = [...memory.settled, ...memory.cancelled].reduce((sum, one) => sum + one.burned, 0);
  expect(names.reduce((sum, name) => sum + memory.balance(name), 0)).toBe(names.length * START_COINS - burned);
}

/** The match as the core has it at every turn, from its record alone. */
function truthOf(seed: string, lightningSeats: readonly Seat[], moves: readonly unknown[]): ReadonlyMap<string, fives.FivesState> {
  const opened = startMatch({ rules: "fives", seed, target: TARGET, ...(lightningSeats.length > 0 ? { lightning: { seed: lightningSeed(seed), seats: lightningSeats } } : {}) });
  if (!opened.ok) throw new Error("no such match");
  const at = new Map<string, fives.FivesState>();
  let state = opened.state as fives.FivesState;
  for (const move of [undefined, ...moves]) {
    if (move !== undefined) state = applyCommand(state, move).state as fives.FivesState;
    at.set(`${state.round} ${state.turnId} ${state.phase.kind}`, state);
  }
  return at;
}

/** The round as one may see it: while it is played, of the hands only their own, and of the charged tiles too. */
function phaseFor(you: Seat | null, { phase, lightning }: fives.FivesState): unknown {
  if (phase.kind !== "playing") return phase;
  const { kind, hands, laid, turn, passesInRow, lead, passedOn } = phase;
  const { revealed = [], charges = [] } = lightning ?? {};
  const charged = charges.find(({ seat }) => seat === you)?.tile;
  if (charged !== undefined) seen.add("charged");
  if (revealed.length > 0) seen.add("revealed");
  return {
    ...{ kind, laid, turn, passesInRow, lead, passedOn },
    handCounts: hands.map((hand) => hand.length),
    ...(revealed.length > 0 ? { revealed } : {}),
    ...(you === null ? {} : { hand: hands[you], ...(charged !== undefined ? { chargedTile: charged } : {}) })
  };
}

/** Each frame of a match is the table as the core has it, and shows its receiver no hand in play but their own. */
function expectTrueTables(client: Client, matchId: string, truth: ReadonlyMap<string, fives.FivesState>): void {
  for (const { you, table } of client.fivesTables()) {
    if (table.matchId !== matchId) continue;
    const { autopilot: _autopilot, turnClock: _turnClock, nextRoundAt: _nextRoundAt, ...shown } = table;
    const state = truth.get(`${table.round} ${table.turnId} ${table.phase.kind}`)!;
    const { rules, target, round, turnId, totals, scoredAt, gains } = state;
    expect(shown).toEqual({ rules, matchId, target, round, turnId, totals, scoredAt, gains, phase: phaseFor(you, state) });
  }
}

/** The owner opens the next match, with whoever is still there and bots in the seats that are free. */
async function playAgain(world: ClassicWorld, people: readonly Person[], roomId: string): Promise<Person[]> {
  const [owner] = people as [Person];
  const still = people.filter((person) => person.here && !person.left);
  owner.client.say({ type: "CLASSIC_PLAY_AGAIN", roomId });
  await world.settle();
  for (const [seat, { kind }] of owner.client.room()!.room.seats.entries()) if (kind === "free") owner.client.say({ type: "CLASSIC_ADD_BOT", roomId, seat });
  await world.settle();
  await world.advance(20_000);
  seen.add("played again");
  return still;
}

async function evening(nth: number): Promise<void> {
  const random = createDealRng(`fives-evening-${nth}`);
  const names = NAMES.slice(0, 1 + Math.floor(random() * 4));
  const fee = oneOf([1, 7, 100, 333], random);
  let matches = 0;
  const seedOf = (match: number): string => `fives-${nth}-${match}`;
  const world = new ClassicWorld({ fives: true, tables: "live", seeds: () => seedOf((matches += 1)), lightningOwners: async () => new Set(nth % 2 === 0 ? ["p0", "p2"] : []) });
  const owners = ([0, 2] as const).filter((seat) => nth % 2 === 0 && seat < names.length);
  const clients = await world.connectAll(names, { fives: true });
  const [watcher] = (await world.connectAll(["watcher"], { fives: true })) as [Client];
  const old = await world.connectAll([...names, "watcher"]);
  const roomId = await world.fivesMatch(clients, fee, TARGET);
  watcher.view(roomId);

  let people = names.map((name, seat): Person => ({ name, seat: seat as Seat, client: clients[seat]!, here: true, left: false }));
  const everyone = new Set<Client>([watcher, ...clients]);
  const closesAt = nth % 4 === 0 ? 5 + Math.floor(random() * 40) : Infinity;
  for (;;) {
    let steps = 0;
    await playMatch(world, people, roomId, random, () => (steps += 1) > closesAt);
    people.forEach(({ client }) => everyone.add(client));
    const { settled } = world.memory;
    if (settled.length < matches) break;
    const truth = truthOf(seedOf(matches), owners.filter((seat) => people.some((person) => person.seat === seat)), settled.at(-1)!.record!.moves);
    for (const client of everyone) expectTrueTables(client, `${roomId}:m${matches}`, truth);
    const played = watcher.fivesTables().flatMap((frame) => (frame.type === "CLASSIC_EVENT" && frame.table.matchId === `${roomId}:m${matches}` ? frame.events : [])).filter((event) => event.type === "PLAYED");
    expect(played).toHaveLength(settled.at(-1)!.record!.moves.filter(({ type }) => type !== "NEXT_ROUND").length);
    for (const { end, source } of played) seen.add(`${source} ${end}`);
    const [owner] = people;
    if (matches === 3 || owner?.name !== "p0" || !owner.here || owner.left) break;
    people = await playAgain(world, people, roomId);
  }
  await world.rooms.stop();

  for (const client of everyone) for (const code of client.errors()) seen.add(code);
  for (const page of old) expect(page.classic()).toEqual([]);
  expect(world.logged.filter((line) => line.includes("failed"))).toEqual([]);
  expectBalanced(world, fee, names);
}

it(`${EVENINGS} evenings of All Fives: every coin paid in is paid out, burned or given back once, and each is sent their own hand alone`, async () => {
  for (let nth = 0; nth < EVENINGS; nth += 1) {
    await evening(nth).catch((error: unknown) => {
      throw new Error(`evening ${nth}`, { cause: error });
    });
  }
  const all = ["finished", "left", "absent", "came back", "played again", "paid", "all burned", "cut short", "charged", "revealed", ...["left", "right", "up", "down"].flatMap((end) => [`player ${end}`, `timeout ${end}`]), "stale_turn", "not_your_turn", "illegal_play"];
  expect(all.filter((what) => !seen.has(what))).toEqual([]);
}, 600_000);
