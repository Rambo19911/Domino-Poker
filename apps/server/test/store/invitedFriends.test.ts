import { FRIENDS_CONFIG } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ProfileService } from "../../src/profile/ProfileService.js";
import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { ReferralStore } from "../../src/storage/ReferralStore.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { LoadoutService } from "../../src/store/LoadoutService.js";
import { StoreService } from "../../src/store/StoreService.js";
import { WalletService } from "../../src/wallet/WalletService.js";
import { createTestSchema, postgresUrl } from "../cup/pgSchema.js";

/** What a player gets for friends who came by their link and play: no row gives it, and nothing takes it away. */

const TITLE = "reward.title.the-host";
const FRAME = "reward.frame.open-house";
const TROPHY = "trophy.club-host";
const { title, frame, trophy } = FRIENDS_CONFIG.hostSteps;
const NOW = Date.UTC(2027, 0, 1);

const openSqlite = async () => {
  const storage = new SqliteStorage({ filename: ":memory:" });
  return { storage, drop: () => storage.close() };
};
const openPostgres = async () => {
  const schema = await createTestSchema("invited_friends");
  const storage = await PostgresStorage.open(schema.url);
  const drop = async () => {
    await storage.close();
    await schema.drop();
  };
  return { storage, drop };
};

/** SQLite always runs; PostgreSQL runs when `TEST_POSTGRES_DATABASE_URL` is set. */
describe.each([
  { name: "SQLite", open: openSqlite, available: true },
  { name: "PostgreSQL", open: openPostgres, available: postgresUrl !== undefined && postgresUrl !== "" }
])("what invited friends who play bring on $name", ({ open, available }) => {
  describe.runIf(available)("from the link to the look", () => {
    let storage: SqliteStorage | PostgresStorage;
    let drop: () => Promise<void>;
    let referrals: ReferralStore;
    let loadouts: LoadoutService;
    let store: StoreService;
    let profiles: ProfileService;
    let friends: number;

    beforeEach(async () => {
      ({ storage, drop } = await open());
      const clock = () => NOW;
      const wallet = new WalletService({ coins: storage, clock });
      referrals = new ReferralStore(storage);
      loadouts = new LoadoutService({ store: storage, wallet, referrals, clock });
      store = new StoreService(wallet, { referrals });
      profiles = new ProfileService({ store: storage, wallet, loadouts, referrals });
      friends = 0;
      await join("ann");
    });
    afterEach(() => drop());

    const join = (id: string) => storage.createUser({ id, username: id, usernameNorm: id, passwordHash: "x", avatar: "avatar-01", createdAt: NOW, updatedAt: NOW });

    /** So many friends more have come by Ann's link; those who `play` have played enough. */
    async function invite(count: number, play = true): Promise<void> {
      const code = await referrals.codeOf("ann", NOW);
      for (const last = friends + count; friends < last; friends += 1) {
        const friend = `friend-${friends}`;
        await join(friend);
        expect(await referrals.claim(friend, code, NOW)).toMatchObject({ answer: "claimed" });
        if (play) await referrals.played(friend, NOW);
      }
    }

    const rewards = async (id = "ann") => (await store.listOwned(id)).filter((item) => item.startsWith("reward."));
    const cardOf = async (id: string) => profiles.publicProfile((await storage.getUserById(id))!.publicKey);

    it(`with ${frame - 1} friends there is no frame, with ${frame} there is, and it stays on when a friend's account is deleted`, async () => {
      await invite(frame - 1);
      expect(await rewards()).toEqual([TITLE]);
      expect(await loadouts.save("ann", { frame: FRAME })).toEqual({ ok: false, error: "not_owned" });

      await invite(1);
      expect(await rewards()).toEqual([TITLE, FRAME]);
      expect(await loadouts.save("ann", { title: TITLE, frame: FRAME })).toMatchObject({ ok: true });

      for (const id of ["friend-0", "friend-9"]) expect(await storage.hardDeleteUser(id)).toBe("deleted");
      expect(await rewards()).toEqual([TITLE, FRAME]);
      expect((await loadouts.view("ann")).loadout).toEqual({ title: TITLE, frame: FRAME });
      expect(await loadouts.listLooks(["ann"])).toEqual(new Map([["ann", { title: TITLE, frame: FRAME }]]));
      expect((await cardOf("ann"))!.loadout).toEqual({ title: TITLE, frame: FRAME });
    });

    it(`the title comes with the friend number ${title}, for the one who invited alone, and not for friends who do not play`, async () => {
      await invite(title - 1);
      await invite(2, false);
      expect(await rewards()).toEqual([]);
      await invite(1);
      expect(await rewards()).toEqual([TITLE]);
      expect(await rewards("friend-0")).toEqual([]);
    });

    it(`the trophy comes with the friend number ${trophy}, on the card and among those to choose from, and stays`, async () => {
      await invite(trophy - 1);
      expect((await cardOf("ann"))!.trophies).toEqual([]);
      await invite(1);
      await storage.hardDeleteUser("friend-3");
      expect((await cardOf("ann"))!.trophies).toEqual([TROPHY]);
      expect((await profiles.ownProfile("ann"))!.earned).toEqual([TROPHY]);
      expect((await cardOf("friend-1"))!.trophies).toEqual([]);
    });

    it("none of it can be bought", async () => {
      await storage.applyLedger({ id: "rich", userId: "ann", delta: 100_000_000, reason: "admin_adjust", ref: "rich", now: NOW });
      for (const id of [TITLE, FRAME, TROPHY, "title.the-host", "frame.open-house"]) expect(await store.purchase("ann", id, NOW), id).toEqual({ ok: false, reason: "unknown_item" });
      expect(await store.listOwned("ann")).toEqual([]);
    });
  });
});
