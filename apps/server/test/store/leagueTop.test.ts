import { league } from "@domino-poker/shared";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { WeekCloser } from "../../src/league/WeekCloser.js";
import { ParcelService } from "../../src/parcels/ParcelService.js";
import { ProfileService } from "../../src/profile/ProfileService.js";
import { LoadoutService } from "../../src/store/LoadoutService.js";
import { StoreService } from "../../src/store/StoreService.js";
import { WalletService } from "../../src/wallet/WalletService.js";
import { describeIfPostgres } from "../cup/pgSchema.js";
import { LeagueWorld, on } from "../league/leagueWorld.js";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

/** What a player gets for the highest level of the league: no row gives it, and no later week takes it away. */

const TITLE = "reward.title.grand-champion";
const EMBLEM = "reward.emblem.domino-league";
const TROPHY = "trophy.league-champion";
const LOOK = { title: TITLE, medallion: EMBLEM };
const WEEK = [0, 1, 2, 3, 4, 5, 6];
const TOP = league.LEAGUE_LEVELS.length;

let world: LeagueWorld;
let loadouts: LoadoutService;
let store: StoreService;
let profiles: ProfileService;
let parcels: ParcelService;
let now: number;

describeIfPostgres("what the top of the league brings (real PostgreSQL)", () => {
  beforeAll(async () => {
    world = await LeagueWorld.open();
    const { storage, stores: [leagueStore] } = world;
    const clock = () => now;
    const wallet = new WalletService({ coins: storage, clock });
    loadouts = new LoadoutService({ store: storage, wallet, league: leagueStore, clock });
    store = new StoreService(wallet, { league: leagueStore });
    profiles = new ProfileService({ store: storage, wallet, loadouts, league: leagueStore });
    parcels = new ParcelService({ db: storage, profiles, onOpened: () => undefined, onLaid: () => undefined, clock, log: () => undefined });
  });
  afterAll(() => world.close());
  beforeEach(async () => {
    now = on(0);
    await world.clear();
  });

  /** The account plays every day of a week, each for so many points against 90 of its bot, and the week is closed. */
  async function playWeek(userId: string, nr: number, points: number): Promise<void> {
    for (const day of WEEK) await world.play(userId, 7 * nr + day, points);
    await world.botsPlay({ medium: 90, hard: 90, epic: 90 });
    await endWeek(nr);
  }

  async function endWeek(nr: number): Promise<void> {
    now = on(7 * (nr + 1));
    await new WeekCloser({ store: world.stores[0], standIn: async () => undefined, isOn: () => true, prizeCame: () => undefined, clock: () => now }).round();
  }

  const levelOf = async (userId: string) => (await world.rows("SELECT level, best_level FROM league_players WHERE user_id = $1", [userId]))[0];
  const rewards = async (userId: string) => (await store.listOwned(userId)).filter((id) => id.startsWith("reward."));
  const cardOf = async (userId: string) => (await profiles.publicProfile((await world.storage.getUserById(userId))!.publicKey))!;
  /** The things that wait in boxes: the prizes of the weeks are coins. */
  const eggs = async (userId: string) => (await parcels.waiting(userId)).parcels.flatMap(({ kind, item, why }) => (item === null ? [] : [{ kind, item, why }]));

  it("comes with the climb to 0-0, each thing in a box of its own, and falling from there takes none of the three away", async () => {
    await world.players({ ann: TOP - 1 });
    expect([await rewards("ann"), (await cardOf("ann")).trophies, await eggs("ann")]).toEqual([[], [], []]);
    expect(await loadouts.save("ann", LOOK)).toEqual({ ok: false, error: "not_owned" });

    await playWeek("ann", 0, 110);
    expect(await levelOf("ann")).toEqual({ level: TOP, best_level: TOP });
    expect(await rewards("ann")).toEqual([TITLE, EMBLEM]);
    expect(await eggs("ann")).toEqual([EMBLEM, TITLE, TROPHY].map((item) => ({ kind: "egg", item, why: { of: "newThing" } })));
    expect(await loadouts.save("ann", LOOK)).toMatchObject({ ok: true });

    await playWeek("ann", 1, 0);
    expect(await levelOf("ann")).toEqual({ level: TOP - 1, best_level: TOP });
    expect(await rewards("ann")).toEqual([TITLE, EMBLEM]);
    expect((await loadouts.view("ann")).loadout).toEqual(LOOK);
    expect(await loadouts.listLooks(["ann"])).toEqual(new Map([["ann", { title: TITLE }]]));
    expect(await cardOf("ann")).toMatchObject({ trophies: [TROPHY], loadout: LOOK });
    expect((await profiles.ownProfile("ann"))!.earned).toEqual([TROPHY]);
  });

  it("is for nobody on level 9, nor for who has never played, and none of it can be bought", async () => {
    await world.players({ ben: TOP - 1 });
    await world.accounts(["cid"]);
    await world.storage.applyLedger({ id: "rich", userId: "ben", delta: 100_000_000, reason: "admin_adjust", ref: "rich", now: on(0) });
    for (const id of [TITLE, EMBLEM, TROPHY]) expect(await store.purchase("ben", id, on(0)), id).toEqual({ ok: false, reason: "unknown_item" });
    for (const id of ["ben", "cid"]) expect([await rewards(id), (await cardOf(id)).trophies, await eggs(id)], id).toEqual([[], [], []]);
  });
});
