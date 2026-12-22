import { afterEach, expect, it, vi } from "vitest";

import { LEASE_TTL_MS } from "../../src/cup/CupConductor.js";
import { WAKE_INTERVAL_MS } from "../../src/cup/mountCup.js";
import type { LightningOwners } from "../../src/store/lightning.js";
import { describeIfPostgres } from "../cup/pgSchema.js";
import { PlayWorld, START } from "../cup/playWorld.js";
import { lookAtEverything } from "../cup/secrecy.js";
import { hex, tilesIn } from "../cup/tableWorld.js";

// Thousands of fake-clock steps against a real database: the time grows with the machine's load.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const SEED = Uint8Array.from({ length: 32 }, (_, index) => (index * 37 + 11) & 0xff);

describeIfPostgres("Lightning in the Weekly Cup, over a restart (real PostgreSQL, real tables)", () => {
  let world: PlayWorld;
  /** The accounts that own it, and every question that was asked. */
  const owners = new Set<string>();
  const asked: (readonly string[])[] = [];
  const lightningOwners: LightningOwners = async (userIds) => {
    asked.push(userIds);
    return new Set(userIds.filter((userId) => owners.has(userId)));
  };

  afterEach(() => world.close());

  const backUp = async (): Promise<void> => {
    const crashedAt = world.clock.now();
    await world.startAgain();
    await world.advanceTo(crashedAt + LEASE_TTL_MS + WAKE_INTERVAL_MS);
  };

  it("the owners are asked about once, before the first deal; a table keeps them over crashes, and nobody learns more than they may", async () => {
    world = await PlayWorld.open({ seed: SEED, lightningOwners });
    const [outsider, ...ids] = await world.addAccounts(10);
    ids.forEach((id) => owners.add(id));
    await world.toTheStart(ids, []);
    await world.advanceTo(START + 10_000);

    const people = world.opened.map(({ input }) => input.table.seats.filter((seat) => seat.kind === "user").map((seat) => seat.seat));
    expect(world.opened.map(({ input }) => input.lightningSeats)).toEqual(people);
    expect(asked.map((userIds) => userIds.length)).toEqual(people.map((seats) => seats.length));

    // The process dies before any checkpoint is written, and by the time it is back nobody owns it any more.
    owners.clear();
    await world.crash();
    await backUp();
    expect(world.opened.slice(3).map(({ input }) => input.lightningSeats)).toEqual(people);
    expect(asked).toHaveLength(3);

    const seated = await world.net.connect(ids[0]!);
    const watcher = await world.net.connect(outsider!);
    expect(watcher.watch({ cupId: world.opened[0]!.input.cupId, stage: 0, tableNo: 1 })).toMatchObject({ ok: true });
    await world.run(() => seated.table()?.view.game.currentRound === 2);
    await world.advanceTo(world.clock.now() + 3_000);

    // It dies again in the middle of round 2: what is saved is whose charge is left, and nothing of what it will be.
    const saved = await world.rows<{ state_json: string }>(`SELECT state_json FROM cup_checkpoints WHERE stage_idx = 0`);
    expect(saved).toHaveLength(3);
    for (const { state_json } of saved) {
      const charges = (JSON.parse(state_json) as { game: { charges: { fromRound: number }[] } }).game.charges;
      expect(charges.every((charge) => charge.fromRound > 1 && Object.keys(charge).length === 2)).toBe(true);
      expect(state_json).not.toContain(hex(SEED).slice(0, 12));
    }
    await world.crash();
    await backUp();

    // What the admin's page is given while the tables are played.
    const overview = JSON.stringify(await world.admin.overview());
    expect(overview).toContain('"tables"');
    expect(overview).not.toMatch(/chargedTile|revealed|lightning/u);
    expect(overview).not.toContain(hex(SEED).slice(0, 12));
    expect(tilesIn(JSON.parse(overview))).toEqual([]);

    await world.run(() => world.decisions.length === 2);
    expect(lookAtEverything(world.net).toWatchers).toBeGreaterThan(50);
    const sent = world.net.sent.map(({ payload }) => payload).join("");
    expect(sent).toContain('"chargedTile"');
    expect(sent).toContain('"revealed"');
    expect(world.lines.filter((line) => /[0-9a-f]{32}|side1/u.test(line))).toEqual([]);
    // The next stage's tables are new ones: they are asked about anew.
    expect(asked.length).toBeGreaterThan(3);
  });
});
