import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { WalletService } from "../../src/wallet/WalletService.js";
import { createTestSchema, postgresUrl } from "../cup/pgSchema.js";
import { MpWorld, type MpClient } from "../update/mpWorld.js";

const FEE = 1_000;
const HOUR_MS = 60 * 60_000;

const openSqlite = async () => {
  const storage = new SqliteStorage({ filename: ":memory:" });
  return { storage, drop: async () => storage.close() };
};
const openPostgres = async () => {
  const schema = await createTestSchema("hour_of_a_room");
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
])("a room that waits and ends after its hour, on $name", ({ open, available }) => {
  describe.runIf(available)("ann is its host and ben sits in it", () => {
    let wallet: WalletService;
    let drop: () => Promise<void>;
    let world: MpWorld;
    let ann: MpClient;
    let ben: MpClient;
    /** Somebody in the lobby. */
    let watcher: MpClient;

    beforeEach(async () => {
      const opened = await open();
      drop = opened.drop;
      wallet = new WalletService({ coins: opened.storage, entryHolds: opened.storage, clock: () => world.timer.now() });
      world = new MpWorld({ router: { wallet } });
      for (const id of ["ann", "ben"]) {
        await opened.storage.createUser({ id, username: id, usernameNorm: id, passwordHash: "x", avatar: "avatar-01", createdAt: 1, updatedAt: 1 });
        await wallet.grantSignupBonus(id);
      }
      [ann, ben, watcher] = [await world.connect("ann"), await world.connect("ben"), await world.connect("watcher", true)];
    });
    afterEach(() => drop());

    const purses = (): Promise<number[]> => Promise.all(["ann", "ben"].map((id) => wallet.getBalance(id)));
    const hourPasses = (): void => {
      world.timer.advance(HOUR_MS);
      world.gateway.sweepExpiredRooms();
    };
    /** Until every coin on its way has arrived. */
    const settled = () => world.router.settled();

    async function annAndBen(entryFee: number): Promise<string> {
      const { room } = await ann.ask({ type: "CREATE_ROOM", entryFee }, "ROOM_CREATED");
      await ben.ask({ type: "JOIN_ROOM", roomId: room.id, seatIndex: 1 }, "ROOM_JOINED");
      return room.id;
    }

    it("both are told that it is gone, nobody else is, and both can sit down elsewhere", async () => {
      const roomId = await annAndBen(0);
      hourPasses();
      for (const player of [ann, ben]) expect(player.all("ROOM_LEFT")).toEqual([{ type: "ROOM_LEFT", roomId, reason: "gone" }]);
      expect(watcher.all("ROOM_LEFT")).toEqual([]);
      await ann.ask({ type: "CREATE_ROOM" }, "ROOM_CREATED");
      await ben.ask({ type: "CREATE_ROOM" }, "ROOM_CREATED");
    });

    it("the fee is back once, and they are told once, however often the server looks again", async () => {
      const before = await purses();
      await annAndBen(FEE);
      expect(await purses()).toEqual(before.map((coins) => coins - FEE));
      hourPasses();
      hourPasses();
      await settled();
      expect(await purses()).toEqual(before);
      for (const player of [ann, ben]) {
        expect(player.all("ROOM_LEFT")).toHaveLength(1);
        expect(player.last("WALLET_UPDATED")).toMatchObject({ balance: before[0] });
      }
    });
  });
});
