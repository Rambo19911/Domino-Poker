import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ProfileService } from "../../src/profile/ProfileService.js";
import { ReferralStore } from "../../src/storage/ReferralStore.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { LoadoutService } from "../../src/store/LoadoutService.js";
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

  it("of the own card's trophies too", async () => {
    expect(await profiles.ownProfile("ann")).toMatchObject({ earned: [] });
    expect(asked.filter((question, at) => asked.indexOf(question) !== at)).toEqual([]);
    expect(asked).toHaveLength(8);
  });
});
