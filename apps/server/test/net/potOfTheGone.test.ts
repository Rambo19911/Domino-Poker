import { STARTING_COINS } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { MatchPayoutService } from "../../src/wallet/MatchPayoutService.js";
import { WalletService } from "../../src/wallet/WalletService.js";
import { createTestSchema, postgresUrl } from "../cup/pgSchema.js";
import { MpWorld, type MpClient } from "../update/mpWorld.js";

const FEE = 1_000;
const POT = 2 * FEE;
/** What a match gives somebody whose connection is lost. */
const GRACE_MS = 60_000;

const openSqlite = async () => {
  const storage = new SqliteStorage({ filename: ":memory:" });
  return { storage, drop: async () => storage.close() };
};
const openPostgres = async () => {
  const schema = await createTestSchema("pot_of_the_gone");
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
])("the pot of ann and ben, whose connections are lost in the match, on $name", ({ open, available }) => {
  describe.runIf(available)("each has paid the fee", () => {
    let storage: SqliteStorage | PostgresStorage;
    let drop: () => Promise<void>;
    let world: MpWorld;
    let payouts: MatchPayoutService;
    let roomId: string;
    let ann: MpClient;
    let ben: MpClient;
    /** What the start of a match waits for: who owns Lightning is asked first. */
    let owners: Promise<ReadonlySet<string>>;

    beforeEach(async () => {
      ({ storage, drop } = await open());
      const wallet = new WalletService({ coins: storage, entryHolds: storage, clock: () => world.timer.now() });
      payouts = new MatchPayoutService({ wallet });
      owners = Promise.resolve(new Set());
      // As `index.ts` puts them together, as far as the pot goes.
      world = new MpWorld({
        rooms: {
          onMatchStarted: (record) => payouts.matchStarted(record),
          onMatchFinished: (id, standings) => void payouts.gameOver(id, standings),
          onPlayerForfeited: (id, seat) => payouts.playerForfeited(id, seat),
          onRoomAbandoned: (id) => payouts.matchAbandoned(id)
        },
        router: { wallet, lightningOwners: () => owners }
      });
      for (const id of ["ann", "ben"]) {
        await storage.createUser({ id, username: id, usernameNorm: id, passwordHash: "x", avatar: "avatar-01", createdAt: 1, updatedAt: 1 });
        await wallet.grantSignupBonus(id);
      }
      [ann, ben] = [await world.connect("ann"), await world.connect("ben")];
      roomId = await world.match([ann, ben], FEE);
    });

    afterEach(() => drop());

    const goes = (player: MpClient): void => world.gateway.close(player);
    /** What the match has brought each so far. */
    async function won(): Promise<{ ann: number; ben: number }> {
      await Promise.all([world.router.settled(), payouts.settled()]);
      const [anns, bens] = [await storage.getBalance("ann"), await storage.getBalance("ben")];
      return { ann: anns - STARTING_COINS, ben: bens - STARTING_COINS };
    }
    /** The next process on the same database, which knows of no room any more. */
    async function serverStartsAnew(): Promise<void> {
      const next = new WalletService({ coins: storage, entryHolds: storage, clock: () => world.timer.now() });
      await next.refundOrphanedEntries(async () => false);
    }

    it.each([
      { what: "ben was there all along", isBenAway: false },
      { what: "ben was away as her minute ended, and is back", isBenAway: true }
    ])("ann never comes back: the whole pot is ben's, $what", async ({ isBenAway }) => {
      goes(ann);
      world.timer.advance(GRACE_MS - 10_000);
      if (isBenAway) goes(ben);
      world.timer.advance(20_000);
      if (isBenAway) ben = await world.comesBack("ben", ben);
      world.timer.runUntil(() => !world.rooms.isOpen(roomId));

      expect(await won()).toEqual({ ann: -FEE, ben: POT - FEE });
      await serverStartsAnew();
      expect(await won()).toEqual({ ann: -FEE, ben: POT - FEE });
    });

    it("ben sets a new password: his page goes on as a guest's, he signs in again, and what he wins is his, once", async () => {
      const { reconnectToken } = ben.last("WELCOME")!;
      world.gateway.disconnectUser("ben", "passwordReset");
      expect([ben.closedWith, ann.closedWith]).toEqual([4004, undefined]);
      const guest = await world.connect("ben", true, reconnectToken);
      expect(guest.last("STATE_SNAPSHOT")).toBeDefined();
      ben = await world.comesBack("ben", guest);
      goes(ann);
      world.timer.runUntil(() => !world.rooms.isOpen(roomId));

      expect(await won()).toEqual({ ann: -FEE, ben: POT - FEE });
      await serverStartsAnew();
      expect(await won()).toEqual({ ann: -FEE, ben: POT - FEE });
    });

    it("ann's account is deleted in the middle of the match: the whole pot is ben's", async () => {
      await storage.hardDeleteUser("ann");
      world.gateway.disconnectUser("ann", "deleted");
      world.timer.runUntil(() => !world.rooms.isOpen(roomId));

      expect((await won()).ben).toBe(POT - FEE);
      await serverStartsAnew();
      expect((await won()).ben).toBe(POT - FEE);
    });

    it.each([
      { what: "both at once", between: 0 },
      { what: "one after the other", between: GRACE_MS - 10_000 }
    ])("nobody comes back, gone $what: the match ends a minute after the last one went, and the pot is nobody's", async ({ between }) => {
      goes(ann);
      world.timer.advance(between);
      goes(ben);
      world.timer.advance(GRACE_MS - 1);
      expect(world.rooms.isOpen(roomId)).toBe(true);
      world.timer.advance(1);
      expect(world.rooms.isOpen(roomId)).toBe(false);

      expect(await won()).toEqual({ ann: -FEE, ben: -FEE });
      await serverStartsAnew();
      expect(await won()).toEqual({ ann: -FEE, ben: -FEE });
    });

    it("both go as the next match begins: it ends after the minute, each fee is spent once and nobody has the pot", async () => {
      for (const player of [ann, ben]) await player.ask({ type: "LEAVE_ROOM" }, "ROOM_LEFT");
      expect(await won()).toEqual({ ann: -FEE, ben: -FEE });
      let answer = (): void => undefined;
      owners = new Promise((resolve) => (answer = () => resolve(new Set())));
      roomId = await world.room([ann, ben], FEE);
      ann.say({ type: "START_GAME" });
      [ann, ben].forEach(goes);
      answer();
      await vi.waitFor(() => expect(world.rooms.getRoomView(roomId).status).toBe("IN_GAME"));
      world.timer.advance(GRACE_MS);
      expect(world.rooms.isOpen(roomId)).toBe(false);

      expect(await won()).toEqual({ ann: -2 * FEE, ben: -2 * FEE });
      await serverStartsAnew();
      expect(await won()).toEqual({ ann: -2 * FEE, ben: -2 * FEE });
    });

    it.each([
      { what: "while both are away", isBenBack: false },
      { what: "after ann's seat went to a bot", isBenBack: true }
    ])("the server dies $what: each has the fee back, once", async ({ isBenBack }) => {
      goes(ann);
      world.timer.advance(GRACE_MS - 10_000);
      goes(ben);
      world.timer.advance(20_000);
      if (isBenBack) await world.comesBack("ben", ben);
      world.timer.advance(1);

      for (let starts = 0; starts < 2; starts += 1) {
        await serverStartsAnew();
        expect(await won()).toEqual({ ann: 0, ben: 0 });
      }
    });
  });
});
