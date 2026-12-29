import { TEAM_PRICE } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ProfileService } from "../../src/profile/ProfileService.js";
import { ReferralStore } from "../../src/storage/ReferralStore.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { LoadoutService } from "../../src/store/LoadoutService.js";
import { TeamService } from "../../src/teams/TeamService.js";
import { WalletService } from "../../src/wallet/WalletService.js";

describe("one look at a player's card", () => {
  let storage: SqliteStorage;
  /** Every question to the database, with what it was asked about. */
  let asked: string[];
  let profiles: ProfileService;

  beforeEach(async () => {
    storage = new SqliteStorage({ filename: ":memory:" });
    await storage.createUser({ id: "ann", username: "ann", usernameNorm: "ann", passwordHash: "x", avatar: "avatar-01", createdAt: 1, updatedAt: 1 });
    asked = [];
    const db = new Proxy(storage, {
      get(target, name) {
        const value: unknown = Reflect.get(target, name, target);
        if (typeof value !== "function") return value;
        return (...args: unknown[]) => {
          asked.push(`${String(name)} ${JSON.stringify(args)}`);
          return value.apply(target, args) as unknown;
        };
      }
    });
    const clock = () => 1;
    const wallet = new WalletService({ coins: db, clock });
    const deeds = { patrons: db, referrals: new ReferralStore(db) };
    profiles = new ProfileService({ store: db, wallet, loadouts: new LoadoutService({ store: db, wallet, clock, ...deeds }), ...deeds });
  });
  afterEach(() => storage.close());

  it("asks the database nothing twice, and no more than this", async () => {
    const { publicKey } = (await storage.getUserById("ann"))!;
    expect(await profiles.publicProfile(publicKey)).toMatchObject({ username: "ann", trophies: [] });
    expect(asked.filter((question, at) => asked.indexOf(question) !== at)).toEqual([]);
    // The account; what it bought (3), what it wears, its tree (2), its weekly tasks, and three deeds: bosses, cups, friends.
    expect(asked).toHaveLength(11);
  });

  it("asks nothing more for the team and the trophy of who has founded it", async () => {
    const purse = new WalletService({ coins: storage, clock: () => 1 });
    await purse.grantSignupBonus("ann");
    await purse.adminAdjust("ann", "for-a-team", TEAM_PRICE);
    const nothing = () => undefined;
    const teams = await TeamService.start({
      db: storage, accounts: storage, crests: { prepare: async () => undefined }, words: { list: () => [], filter: (text) => text }, onBalance: nothing, onFounded: nothing,
      tell: nothing, onlineSince: nothing, arePayoutsOn: () => true, isCrystalOn: () => true, clock: () => 1
    });
    const team = { name: "Night Owls", tag: "OWL", crest: "1-1-1-1-2-1-v1" };
    expect(await teams.found("ann", { pressId: "press", ...team })).toMatchObject({ isNew: true });
    const { publicKey } = (await storage.getUserById("ann"))!;
    expect(await profiles.publicProfile(publicKey)).toMatchObject({ team, trophies: ["trophy.team-founder"] });
    expect(asked).toHaveLength(11);
  });

  it("of the own card's trophies too", async () => {
    expect(await profiles.ownProfile("ann")).toMatchObject({ earned: [] });
    expect(asked.filter((question, at) => asked.indexOf(question) !== at)).toEqual([]);
    expect(asked).toHaveLength(8);
  });
});
