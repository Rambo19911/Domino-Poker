import { FRIENDS_CONFIG, INVITE_COINS } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { PlayerInvitations as SeenByThePanel } from "../../../admin/lib/invitations";
import { AdminInvitationsService, type InvitedView } from "../../src/admin/AdminInvitationsService.js";
import { ParcelStore } from "../../src/storage/ParcelStore.js";
import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { ReferralStore } from "../../src/storage/ReferralStore.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { createTestSchema, postgresUrl } from "../cup/pgSchema.js";

const HOUR = 3_600_000;
const START = Date.UTC(2027, 0, 1, 12);
const HOME = "203.0.113.7";
const { joined, played, inviter: forInviter } = INVITE_COINS;

const openSqlite = async () => {
  const storage = new SqliteStorage({ filename: ":memory:" });
  return { storage, drop: () => storage.close() };
};
const openPostgres = async () => {
  const schema = await createTestSchema("invitations");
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
])("a player's invitations on $name", ({ open, available }) => {
  describe.runIf(available)("as the admin sees them", () => {
    let now: number;
    let storage: SqliteStorage | PostgresStorage;
    let store: ReferralStore;
    let drop: () => Promise<void>;
    let service: AdminInvitationsService;
    let rows = 0;

    beforeEach(async () => {
      ({ storage, drop } = await open());
      now = START;
      store = new ReferralStore(storage);
      service = new AdminInvitationsService({ db: storage, games: storage, clock: () => now });
      await register("ann");
    });
    afterEach(() => drop());

    const register = (id: string) =>
      storage.createUser({ id, username: id.toUpperCase(), usernameNorm: id, passwordHash: "x", avatar: "avatar-01", createdAt: now, updatedAt: now });
    const logsIn = (id: string, ip: string, success = true) =>
      storage.appendLoginAttempt({ id: `l${(rows += 1)}`, userId: id, usernameTried: id, ip, source: "password", success, createdAt: now });
    /** `id` registers an hour later, by the link of `by`, from `ip`. */
    const comes = async (id: string, by = "ann", ip?: string, isBonusOn = true) => {
      const code = await store.codeOf(by, now);
      now += HOUR;
      await register(id);
      if (ip !== undefined) await logsIn(id, ip);
      expect(await store.claim(id, code, now, isBonusOn)).toMatchObject({ answer: "claimed" });
    };
    const plays = async (id: string, mode: "mp" | "sp" = "mp") => {
      const how = mode === "sp" ? { difficulty: "hard" as const, durationMs: 300_000 } : {};
      await storage.recordGameResult({ id: `g${(rows += 1)}`, userId: id, mode, placement: 1, roundCount: 7, bidMet: 7, bidExceeded: 0, bidMissed: 0, completedAt: now, ...how });
    };
    const opensAll = async (id: string) => {
      const parcels = new ParcelStore(storage);
      for (const { ref } of await parcels.waiting(id, [], now)) await parcels.open(id, ref, now);
    };
    const bans = (id: string) => storage.createBan({ id: `b-${id}`, userId: id, reason: "x", kind: "permanent", durationLabel: "Permanent", createdAt: now, createdBy: "admin" });
    /** The panel has its own description of the answer: does not compile when the two part. */
    const look = async (id = "ann", limit = 25, offset = 0) => (await service.of(id, limit, offset)) satisfies SeenByThePanel;
    const friend = async (id: string): Promise<InvitedView> => (await look()).invited.find((one) => one.id === id)!;

    it("who invited nobody and came by nobody's link has none", async () => {
      expect(await look()).toEqual({
        inviter: null,
        friends: { total: 0, played: 0, sharing: 0, unknown: 0, coins: { given: 0, opened: 0 } },
        needed: { games: FRIENDS_CONFIG.inviteGames, days: FRIENDS_CONFIG.inviteDaysPlayed },
        invited: []
      });
    });

    it("the inviter and the invited of one address are marked, on the page of each", async () => {
      await logsIn("ann", HOME);
      await comes("bob", "ann", HOME);
      await comes("cat", "ann", "198.51.100.1");
      expect((await friend("bob")).address).toEqual({ ips: { first: [HOME], more: 0 }, withPlayer: true, with: { first: [], more: 0 } });
      expect((await friend("cat")).address).toBe("own");
      expect((await look()).friends).toMatchObject({ total: 2, sharing: 1, unknown: 0 });
      expect((await look("bob")).inviter).toMatchObject({ id: "ann", name: "ANN", address: { withPlayer: true } });
      expect((await look("cat")).inviter).toMatchObject({ id: "ann", address: "own" });
    });

    it("friends of one address are marked with each other, the inviter's own inviter too, and only a few are named", async () => {
      await comes("bob", "ann", HOME);
      for (const id of ["f1", "f2", "f3", "f4", "f5"]) await comes(id, "bob", HOME);
      const { friends, invited } = await look("bob");
      expect(friends).toMatchObject({ total: 5, sharing: 5 });
      expect(invited.map(({ address }) => address)).toContainEqual({ ips: { first: [HOME], more: 0 }, withPlayer: true, with: { first: ["F1", "F2", "F3"], more: 1 } });
      await logsIn("ann", "198.51.100.9");
      await logsIn("f5", "198.51.100.9");
      expect((await look("bob")).invited.find(({ id }) => id === "f5")!.address).toMatchObject({ ips: { first: ["198.51.100.9", HOME] }, with: { first: ["ANN", "F1", "F2"], more: 2 } });
    });

    it("nobody is marked by an address that is not known, or that somebody only tried from", async () => {
      await comes("bob");
      await comes("cat");
      await logsIn("cat", HOME, false);
      await logsIn("ann", HOME);
      const { friends, invited } = await look();
      expect(invited.map(({ id, address }) => [id, address])).toEqual([["cat", "unknown"], ["bob", "unknown"]]);
      expect(friends).toMatchObject({ sharing: 0, unknown: 2 });
      expect((await look("bob")).inviter!.address).toBe("own");
    });

    it("says how far a friend is, no further than the bonus asks", async () => {
      await comes("bob");
      expect(await friend("bob")).toMatchObject({ createdAt: START + HOUR, playedAt: null, paidAt: null, progress: { games: 0, days: 0, online: false } });
      for (let n = 0; n < 7; n += 1) await plays("bob", "sp");
      expect((await friend("bob")).progress).toEqual({ games: FRIENDS_CONFIG.inviteGames, days: 1, online: false });
      await plays("bob");
      expect((await friend("bob")).progress).toMatchObject({ online: true });
      expect((await look("bob")).inviter!.progress).toMatchObject({ online: true });
    });

    it("tells the coins that were given and those of them that are in a purse", async () => {
      await comes("bob");
      expect(await friend("bob")).toMatchObject({ friendCoins: { given: joined, opened: 0 }, inviterCoins: { given: 0, opened: 0 } });
      await opensAll("bob");
      await store.played("bob", now);
      expect(await friend("bob")).toMatchObject({
        playedAt: now,
        paidAt: now,
        progress: null,
        friendCoins: { given: joined + played, opened: joined },
        inviterCoins: { given: forInviter, opened: 0 }
      });
      await opensAll("ann");
      expect((await friend("bob")).inviterCoins).toEqual({ given: forInviter, opened: forInviter });
      expect((await look()).friends).toMatchObject({ played: 1, coins: { given: forInviter, opened: forInviter } });
    });

    it("keeps apart what somebody got as an invited friend and as an inviter", async () => {
      await comes("bob");
      await comes("cat", "bob");
      await store.played("cat", now);
      expect(await friend("bob")).toMatchObject({ friendCoins: { given: joined } });
      const ofBob = await look("bob");
      expect(ofBob.inviter!.coins).toEqual({ given: joined, opened: 0 });
      expect(ofBob.friends.coins).toEqual({ given: forInviter, opened: 0 });
    });

    it("a friend past the paid places waits, and so does one who is banned; both are told apart", async () => {
      for (let n = 0; n <= FRIENDS_CONFIG.paidFriends; n += 1) {
        await comes(`f${n}`);
        await store.played(`f${n}`, now);
      }
      const last = await friend(`f${FRIENDS_CONFIG.paidFriends}`);
      expect(last).toMatchObject({ playedAt: now, paidAt: null, banned: false, inviterCoins: { given: 0, opened: 0 } });
      await bans(last.id);
      expect(await friend(last.id)).toMatchObject({ banned: true });
      expect((await look()).friends).toMatchObject({ played: 11, coins: { given: 250_000, opened: 0 } });
    });

    it("a friend whose account is gone stays on the list without a name, and what it brought stays", async () => {
      await comes("bob", "ann", HOME);
      await store.played("bob", now);
      await comes("cat", "ann", HOME);
      expect((await look()).friends.sharing).toBe(2);
      expect(await storage.hardDeleteUser("bob")).toBe("deleted");
      expect(await friend("bob")).toEqual({
        id: "bob",
        name: null,
        banned: false,
        address: "unknown",
        createdAt: START + HOUR,
        playedAt: START + HOUR,
        paidAt: START + HOUR,
        progress: null,
        friendCoins: null,
        inviterCoins: { given: forInviter, opened: 0 }
      });
      expect((await look()).friends).toEqual({ total: 2, played: 1, sharing: 0, unknown: 0, coins: { given: forInviter, opened: 0 } });
      await storage.hardDeleteUser("cat");
      expect(await friend("cat"), "how far it was is not known any more").toMatchObject({ name: null, playedAt: null, progress: null });
    });

    it("an inviter whose account is gone is told from nobody", async () => {
      await comes("bob", "ann", HOME);
      await storage.hardDeleteUser("ann");
      expect((await look("bob")).inviter).toMatchObject({ id: null, name: null, banned: false, address: "unknown", createdAt: START + HOUR, coins: { given: joined, opened: 0 } });
    });

    it("the marked ones come first, then the latest, page by page", async () => {
      await comes("one", "ann", HOME);
      await comes("two", "ann", "198.51.100.1");
      await comes("three", "ann", HOME);
      await comes("four");
      const ids = async (limit: number, offset: number) => (await look("ann", limit, offset)).invited.map(({ id }) => id);
      expect(await ids(25, 0)).toEqual(["three", "one", "four", "two"]);
      expect(await ids(3, 0)).toEqual(["three", "one", "four"]);
      expect(await ids(3, 3)).toEqual(["two"]);
      expect(await ids(3, 6)).toEqual([]);
    });

    it("without the bonus the coins are none, not unknown", async () => {
      await comes("bob", "ann", HOME, false);
      expect((await friend("bob")).friendCoins).toEqual({ given: 0, opened: 0 });
      expect((await look("bob")).inviter!.coins).toEqual({ given: 0, opened: 0 });
    });
  });
});
