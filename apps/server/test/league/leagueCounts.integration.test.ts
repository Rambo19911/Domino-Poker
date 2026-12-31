import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { DailyRewardsService } from "../../src/daily/DailyRewardsService.js";
import { TreeService } from "../../src/daily/TreeService.js";
import { playersOn } from "../../src/teams/teamBook.js";
import { WalletService } from "../../src/wallet/WalletService.js";
import { describeIfPostgres } from "../cup/pgSchema.js";
import { LeagueWorld, MONDAY, on } from "./leagueWorld.js";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const DAY_MS = 86_400_000;

let world: LeagueWorld;
let now: number;
let rewards: DailyRewardsService;

/** What the daily rewards and a Team make of a game of the league, saved by its own store. */
describeIfPostgres("the wheel, the tree and the Team after a game of the weekly league (real PostgreSQL)", () => {
  beforeAll(async () => {
    world = await LeagueWorld.open();
    const clock = (): number => now;
    const { storage } = world;
    rewards = new DailyRewardsService({ store: storage, tree: new TreeService({ games: storage, wallet: new WalletService({ coins: storage, clock }), clock }), clock });
  });
  afterAll(() => world.close());
  beforeEach(async () => {
    await world.clear();
    await world.accounts(["ann"]);
  });

  /** The spins earned on the day of this moment, and what the tree knows by then. */
  const earnedAt = async (moment: number): Promise<unknown> => {
    now = moment;
    const { wheel, tree } = await rewards.rewards("ann");
    return { spins: wheel.earned, playedDays: tree?.playedDays, playedToday: tree?.playedToday };
  };

  it("a finished run gives one spin and one played day, also when its last move is saved again", async () => {
    const { groupId, day, rev } = await world.start("ann", 0);
    expect(await earnedAt(on(0))).toEqual({ spins: 0, playedDays: 0, playedToday: false });

    const last = { userId: "ann", day, rev, actions: ["b0"], hints: [], end: { points: 40, at: on(0) + 1 } };
    const [store, other] = world.stores;
    expect(await store.saveRun(last)).toBe(true);
    for (const again of [last, { ...last, rev: rev + 1, end: { points: 40, at: on(1) } }]) expect(await other.saveRun(again)).toBe(false);
    await other.openRun({ userId: "ann", day, groupId, lightning: false, eye: false, startedAt: on(0) + 5 });
    await store.expireRuns(on(1));

    expect(await earnedAt(on(0) + 2)).toEqual({ spins: 1, playedDays: 1, playedToday: true });
    expect(await earnedAt(on(1) + DAY_MS / 2)).toEqual({ spins: 0, playedDays: 1, playedToday: false });
  });

  it("a run that midnight has ended gives none", async () => {
    await world.start("ann", 0);
    await world.stores[0].expireRuns(on(1));
    expect(await earnedAt(on(0) + 2)).toEqual({ spins: 0, playedDays: 0, playedToday: false });
    expect(await earnedAt(on(1) + 2)).toEqual({ spins: 0, playedDays: 0, playedToday: false });
  });

  it("who has finished the run was active for the Team on its day, and who has not was not", async () => {
    await world.accounts(["bob"]);
    await world.rows(
      `INSERT INTO teams (id, name, name_key, tag, tag_key, crest, leader_id, invite_code, closed_through, created_at) VALUES ('owls', 'n', 'n', 't', 't', 'c', 'ann', 'c', '20270101', 1)`
    );
    await world.rows(`INSERT INTO team_members (user_id, team_id, joined_at) VALUES ('ann', 'owls', 1), ('bob', 'owls', 1)`);
    await world.play("ann", 0, 40);
    await world.start("bob", 0);
    await world.stores[0].expireRuns(on(1));

    const active = (day: number) => world.storage.runScript(playersOn("owls", MONDAY + day * DAY_MS), () => true);
    expect(await active(0)).toEqual(new Set(["ann"]));
    expect(await active(1)).toEqual(new Set());
  });
});
