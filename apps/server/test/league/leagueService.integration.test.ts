import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { describeIfPostgres } from "../cup/pgSchema.js";
import { FakeClock } from "../cup/fakeClock.js";
import { dayName, LeagueWorld, on } from "./leagueWorld.js";
import { ServiceWorld } from "./serviceWorld.js";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const MIDNIGHT_FROM = 23 * 3_600_000;
const SUNDAY = 6;
let world: LeagueWorld;
/** A server with the clock at a day of the first week, 01:00 UTC. */
const serverOn = (day: number, nr: 0 | 1 = 0): ServiceWorld => new ServiceWorld(world.stores[nr], new FakeClock(on(day)));

describeIfPostgres("one attempt a day (real PostgreSQL)", () => {
  beforeAll(async () => {
    world = await LeagueWorld.open();
  });
  afterAll(() => world.close());
  beforeEach(async () => {
    await world.clear();
    await world.accounts(["ann", "bob"]);
  });

  it("opened four times at once at two servers is one run, and one table at each", async () => {
    const [one, other] = [serverOn(0), serverOn(0, 1)];
    const openings = await Promise.all([one, other].flatMap(({ service }) => [service.open("ann"), service.open("ann")]));
    expect(openings.map(({ status }) => status)).toEqual(["playing", "playing", "playing", "playing"]);
    expect(await world.rows("SELECT user_id, day, state, rev FROM league_runs")).toEqual([{ user_id: "ann", day: dayName(0), state: "playing", rev: 0 }]);

    // Who deals is drawn, so only whole rounds have a known number of actions. A second table would have saved some of them again.
    await one.play("ann", ({ currentRound }) => currentRound === 2);
    expect(one.calls.filter((call) => call === "saveRun")).toHaveLength(32);
    expect(await world.rows("SELECT rev FROM league_runs")).toEqual([{ rev: 32 }]);
    // The other server finds out with its next save, and shows the same from then on.
    await other.play("ann", ({ currentRound }) => currentRound === 3);
    expect(await world.rows("SELECT rev FROM league_runs")).toEqual([{ rev: 64 }]);
    await Promise.all([one.service.stop(), other.service.stop()]);
  });

  it("the last day of a week ends the game with no points, and the first of the new week waits until it is closed", async () => {
    const server = serverOn(SUNDAY);
    await server.play("ann", ({ currentRound, completedTricks }) => currentRound === 2 && completedTricks.length === 3);
    await server.pass(MIDNIGHT_FROM);

    expect(server.toldTo("ann").at(-1)).toEqual({ status: "over", day: dayName(SUNDAY) });
    const [run] = await world.rows("SELECT state, points FROM league_runs");
    expect(run).toEqual({ state: "expired", points: null });

    expect([await server.open("ann"), await server.open("bob")]).toEqual([{ status: "counting" }, { status: "counting" }]);
    expect(await world.rows("SELECT user_id FROM league_entries")).toEqual([{ user_id: "ann" }]);
    expect(await world.rows("SELECT day FROM league_runs")).toEqual([{ day: dayName(SUNDAY) }]);

    expect(await world.stores[1].closeWeek(server.now())).toMatchObject({ status: "closed" });
    expect(await server.open("bob")).toMatchObject({ status: "playing", day: dayName(SUNDAY + 1), view: { currentRound: 1 } });
    expect(await server.open("ann")).toMatchObject({ status: "playing", day: dayName(SUNDAY + 1), view: { currentRound: 1 } });
    await server.service.stop();
  });

  it("a finished game keeps its points over midnight, and a deleted account opens nothing", async () => {
    const server = serverOn(0);
    await server.play("ann");
    const over = server.toldTo("ann").at(-1);
    const [run] = await world.rows("SELECT state, points FROM league_runs");
    expect(run).toEqual({ state: "finished", points: over?.status === "over" && over.points });
    await server.pass(MIDNIGHT_FROM);
    expect(server.toldTo("ann").at(-1)).toBe(over);
    expect(await world.rows("SELECT state, points FROM league_runs")).toEqual([run]);

    await world.storage.hardDeleteUser("bob");
    expect(await server.open("bob")).toEqual({ status: "gone" });
    await server.service.stop();
  });
});
