import { Pool, type PoolClient } from "pg";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { LeaseBackedRoomOwnershipGuard } from "../../src/rooms/RoomOwnershipGuard.js";
import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { stopServer } from "../../src/update/shutdown.js";
import { MatchPayoutService } from "../../src/wallet/MatchPayoutService.js";
import { WalletService } from "../../src/wallet/WalletService.js";
import { createTestSchema, describeIfPostgres, type TestSchema } from "../cup/pgSchema.js";
import { MpWorld } from "./mpWorld.js";

vi.setConfig({ testTimeout: 120_000, hookTimeout: 60_000 });

const START = 5_000;
const LEASE_MS = 30_000;
const PEOPLE = ["ann", "ben", "cid", "dan", "eve", "fay", "gus", "hal", "ivy"];

/** The database as one process has it: after `mortality` more statements the process is dead, and none of its transactions ends. */
class ProcessPool {
  statements = 0;
  mortality = Infinity;
  private readonly pool: Pool;

  constructor(connectionString: string) {
    this.pool = new Pool({ connectionString, max: 4 });
    this.pool.on("error", () => undefined);
  }

  private live(): void {
    if (this.statements >= this.mortality) throw new Error("the process is dead");
    this.statements += 1;
  }

  async query(text: string, values?: unknown[]): Promise<never> {
    this.live();
    return (await this.pool.query(text, values)) as never;
  }

  async connect(): Promise<{ query: PoolClient["query"]; release: () => void }> {
    const client = await this.pool.connect();
    const query = async (text: string, values?: unknown[]): Promise<unknown> => (this.live(), client.query(text, values));
    return { query: query as unknown as PoolClient["query"], release: () => client.release(this.statements >= this.mortality) };
  }

  get totalCount(): number {
    return this.pool.totalCount;
  }
  get idleCount(): number {
    return this.pool.idleCount;
  }
  get waitingCount(): number {
    return this.pool.waitingCount;
  }

  end(): Promise<void> {
    return this.pool.end();
  }
}

describeIfPostgres("the fees as the server stops, on PostgreSQL", () => {
  let schema: TestSchema;

  beforeAll(async () => {
    schema = await createTestSchema("shutdown");
    const storage = await PostgresStorage.open(schema.url);
    for (const id of PEOPLE) {
      await storage.createUser({ id, username: id, usernameNorm: id, passwordHash: "x", avatar: "avatar-01", createdAt: 1, updatedAt: 1 });
    }
    await storage.close();
  });

  afterAll(() => schema.drop());

  beforeEach(async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await schema.sql.query("TRUNCATE coin_ledger, coin_balances, mp_entry_holds, room_leases");
    for (const id of PEOPLE) {
      await schema.sql.query("INSERT INTO coin_balances (user_id, balance, updated_at) VALUES ($1, $2, 1)", [id, START]);
    }
  });

  async function balances(): Promise<Record<string, number>> {
    const { rows } = await schema.sql.query<{ user_id: string; balance: string }>("SELECT user_id, balance FROM coin_balances ORDER BY user_id");
    return Object.fromEntries(rows.map((row) => [row.user_id, Number(row.balance)]));
  }

  const holds = async (): Promise<string[]> => (await schema.sql.query<{ user_id: string }>("SELECT user_id FROM mp_entry_holds ORDER BY user_id")).rows.map((row) => row.user_id);

  /** A server as `index.ts` puts it together, as far as multiplayer money goes. */
  async function boot() {
    const pool = new ProcessPool(schema.url);
    const storage = await PostgresStorage.fromPool(pool as never);
    let now = (): number => 1_000;
    const wallet = new WalletService({ coins: storage, entryHolds: storage, clock: () => now() });
    const payouts = new MatchPayoutService({ wallet, onError: () => undefined });
    const ownership = new LeaseBackedRoomOwnershipGuard({ store: storage, ownerInstanceId: "this", ttlMs: LEASE_MS, clock: () => now(), logger: { error: () => undefined, warn: () => undefined } });
    const world = new MpWorld({
      rooms: {
        botPaceMs: 800,
        onMatchStarted: (record) => payouts.matchStarted(record),
        onMatchFinished: (id, standings) => void payouts.gameOver(id, standings),
        onPlayerForfeited: (id, seat) => payouts.playerForfeited(id, seat),
        onRoomAbandoned: (id) => payouts.matchAbandoned(id),
        onRoomCancelled: (id) => payouts.matchCancelled(id)
      },
      router: { wallet, roomOwnership: ownership }
    });
    now = world.timer.now;
    const stop = (): Promise<void> =>
      stopServer({
        stopTaking: () => undefined,
        updates: { stop: async () => undefined },
        rooms: world.rooms,
        settled: () => Promise.all([world.router.settled(), payouts.settled()]),
        wallet,
        releaseLease: (roomId) => ownership.release(roomId),
        tell: (clientId, event) => world.gateway.sendToPlayer(clientId, event),
        classic: undefined,
        cup: undefined,
        closeSockets: async () => world.gateway.closeAll(),
        closeHttp: async () => undefined,
        closeStores: async () => undefined,
        log: () => undefined
      });
    return { pool, storage, wallet, payouts, ownership, world, stop };
  }

  /**
   * ann and ben wait in a paid room; cid plays a paid match that dan has left; fay and
   * gus have just finished one, and its pot is being paid as the server is told to
   * stop; hal waits in a room of another server.
   */
  async function busy() {
    const server = await boot();
    const { world, wallet, payouts, storage } = server;
    const [ann, ben, cid, dan, eve] = [await world.connect("ann"), await world.connect("ben"), await world.connect("cid"), await world.connect("dan"), await world.connect("eve")];
    const waiting = await world.room([ann, ben], 100);
    await world.match([cid, dan, eve], 200);
    await dan.ask({ type: "LEAVE_ROOM" }, "ROOM_LEFT");
    for (const id of ["fay", "gus"]) {
      await wallet.debitEntryFee(id, `entry-${id}`, 300, "over");
    }
    payouts.matchStarted({
      matchId: "over",
      seed: "s",
      numberOfRounds: 1,
      startedAt: 1,
      pot: 600,
      players: ["fay", "gus"].map((id, at) => ({ seatIndex: at, corePlayerId: String(at + 1), kind: "human" as const, clientId: id, userId: id }))
    });
    await wallet.debitEntryFee("hal", "entry-hal", 400, "elsewhere");
    await storage.acquireRoomLease({ roomId: "elsewhere", ownerInstanceId: "other", now: world.timer.now(), ttlMs: 10 * LEASE_MS });
    server.pool.statements = 0;
    return { ...server, waiting, people: { ann, ben, cid, dan, eve } };
  }

  /** The next process: its reconcile pass at `at`, where only a lease can still keep a room alive. */
  async function nextProcess(at: number): Promise<void> {
    const storage = await PostgresStorage.open(schema.url);
    const wallet = new WalletService({ coins: storage, entryHolds: storage, clock: () => at });
    await wallet.refundOrphanedEntries(async (roomId) => ((await storage.getRoomLease(roomId))?.expiresAt ?? 0) > at);
    await storage.close();
  }

  const REFUNDED = { ann: START, ben: START, cid: START, dan: START, eve: START, ivy: START, hal: START - 400 };

  it("every fee of this server's rooms is back at once, a leaver's too; a pot being paid is paid; another server's room is left alone", async () => {
    const server = await busy();
    expect(await balances()).toMatchObject({ ann: 4_900, ben: 4_900, cid: 4_800, dan: 4_800, eve: 4_800, fay: 4_700, gus: 4_700 });

    void server.payouts.gameOver("over", ["1", "2"]);
    await server.stop();

    const after = { ...REFUNDED, fay: START - 300 + 420, gus: START - 300 + 180 };
    expect(await balances()).toEqual(after);
    expect(await holds()).toEqual(["hal"]);
    expect((await schema.sql.query("SELECT room_id FROM room_leases")).rows).toEqual([{ room_id: "elsewhere" }]);
    const { ann } = server.people;
    expect(ann.last("WALLET_UPDATED")).toMatchObject({ balance: START });
    expect(ann.sent.at(-1)).toEqual({ type: "ROOM_LEFT", roomId: server.waiting, reason: "update" });
    await server.storage.close();

    await nextProcess(server.world.timer.now());
    expect(await balances()).toEqual(after);
  });

  it("someone who joins or creates in that very moment gets the fee back and no seat", async () => {
    const server = await busy();
    const [ivy, dan] = [await server.world.connect("ivy"), server.people.dan];
    ivy.say({ type: "JOIN_ROOM", roomId: server.waiting, seatIndex: 2 });
    dan.say({ type: "CREATE_ROOM", entryFee: 1_000 });

    await server.stop();

    expect(await balances()).toMatchObject({ ...REFUNDED, fay: 4_700, gus: 4_700 });
    expect(ivy.all("ROOM_JOINED")).toEqual([]);
    expect(ivy.last("ERROR")).toMatchObject({ code: "FORBIDDEN", message: "The server is restarting." });
    expect(dan.all("ROOM_CREATED")).toEqual([]);
    await server.storage.close();
  });

  it("wherever the process dies on the way, the next one makes everybody whole, once", async () => {
    let finished = false;
    let deaths = 0;
    for (let statements = 0; !finished; statements += 1) {
      await schema.sql.query("TRUNCATE coin_ledger, mp_entry_holds, room_leases");
      await schema.sql.query("UPDATE coin_balances SET balance = $1", [START]);
      const server = await busy();
      server.pool.mortality = statements;

      void server.payouts.gameOver("over", ["1", "2"]);
      await server.stop();
      finished = server.pool.statements < statements;
      deaths += finished ? 0 : 1;
      await server.storage.close();
      // The old process's leases outlive it; until they end nobody is refunded early, and nobody twice.
      await nextProcess(server.world.timer.now());
      await nextProcess(server.world.timer.now() + LEASE_MS);

      const after = await balances();
      const paid = { fay: 5_120, gus: 4_880 };
      const refunded = { fay: START, gus: START };
      expect([paid, refunded], `dead after ${statements} statements`).toContainEqual({ fay: after.fay, gus: after.gus });
      expect(after, `dead after ${statements} statements`).toMatchObject(REFUNDED);
      expect(await holds()).toEqual(["hal"]);
    }
    expect(deaths).toBeGreaterThan(30);
  });

  it("wherever the process dies as a paid room is opened and a seat in it is taken, everybody has their fee back, once", async () => {
    let finished = false;
    let deaths = 0;
    for (let statements = 0; !finished; statements += 1) {
      await schema.sql.query("TRUNCATE coin_ledger, mp_entry_holds, room_leases");
      await schema.sql.query("UPDATE coin_balances SET balance = $1", [START]);
      const { pool, storage, world } = await boot();
      const [ann, ben] = [await world.connect("ann"), await world.connect("ben")];
      pool.statements = 0;
      pool.mortality = statements;

      ann.say({ type: "CREATE_ROOM", entryFee: 100 });
      await world.router.settled();
      const opened = ann.last("ROOM_CREATED");
      if (opened) ben.say({ type: "JOIN_ROOM", roomId: opened.room.id, seatIndex: 1 });
      await world.router.settled();
      finished = pool.statements < statements;
      deaths += finished ? 0 : 1;
      if (finished) expect(await balances()).toMatchObject({ ann: 4_900, ben: 4_900 });
      await storage.close();
      await nextProcess(world.timer.now());
      await nextProcess(world.timer.now() + LEASE_MS);

      expect(await balances(), `dead after ${statements} statements`).toMatchObject({ ann: START, ben: START });
      expect(await holds()).toEqual([]);
    }
    expect(deaths).toBeGreaterThan(10);
  });

  it("a room is not taken for one that is gone while it is being opened: its host has paid, and is not paid back", async () => {
    const { ownership, storage, wallet, world } = await boot();
    const debit = wallet.debitEntryFee.bind(wallet);
    vi.spyOn(wallet, "debitEntryFee").mockImplementation(async (...fee) => {
      const taken = await debit(...fee);
      await nextProcess(world.timer.now()); // Another server looks for fees that nobody's room holds.
      return taken;
    });
    const ann = await world.connect("ann");

    await ann.ask({ type: "CREATE_ROOM", entryFee: 100 }, "ROOM_CREATED");

    expect(await balances()).toMatchObject({ ann: START - 100 });
    expect(await holds()).toEqual(["ann"]);
    expect(ownership.getOwnedRoomCount()).toBe(1);
    await storage.close();
  });

  it("a room that comes to nothing leaves no fee, no hold and no lease behind", async () => {
    const { ownership, storage, world } = await boot();
    const ann = await world.connect("ann");

    expect(await ann.ask({ type: "CREATE_ROOM", entryFee: START + 1 }, "ERROR")).toMatchObject({ code: "INSUFFICIENT_FUNDS" });
    await vi.waitFor(async () => expect((await schema.sql.query("SELECT room_id FROM room_leases")).rows).toEqual([]));

    // Two at once: the second is paid for before it is known that the first has its host.
    ann.say({ type: "CREATE_ROOM", entryFee: 100 });
    ann.say({ type: "CREATE_ROOM", entryFee: 200 });
    await world.router.settled();
    await vi.waitFor(async () => expect((await schema.sql.query("SELECT room_id FROM room_leases")).rows).toHaveLength(1));
    const [opened, ...more] = ann.all("ROOM_CREATED");
    expect(more).toEqual([]);
    expect(ann.last("ERROR")).toMatchObject({ code: "ALREADY_IN_ROOM" });
    expect(await balances()).toMatchObject({ ann: START - opened!.room.entryFee });
    expect(await holds()).toEqual(["ann"]);
    expect(ownership.getOwnedRoomCount()).toBe(1);
    await storage.close();
  });

  /** ann waits in a paid room of hers; ben sat down in it too, and his connection has been gone for as long as a seat is kept. */
  async function benGone() {
    const server = await boot();
    const { world } = server;
    const [ann, ben] = [await world.connect("ann"), await world.connect("ben")];
    const { room } = await ann.ask({ type: "CREATE_ROOM", entryFee: 100 }, "ROOM_CREATED");
    await ben.ask({ type: "JOIN_ROOM", roomId: room.id, seatIndex: 1 }, "WALLET_UPDATED");
    world.gateway.close(ben);
    server.pool.statements = 0;
    return { ...server, ann, goes: () => world.timer.advance(60_000) };
  }

  it("the seat of somebody gone is given up with its fee, once; the room waits on with the fees of who is there", async () => {
    const { ann, goes, world, storage, stop } = await benGone();
    expect(await balances()).toMatchObject({ ann: 4_900, ben: 4_900 });

    goes();
    await world.router.settled();
    expect(await balances()).toMatchObject({ ann: 4_900, ben: START });
    expect(await holds()).toEqual(["ann"]);
    expect(ann.last("ROOM_JOINED")!.room).toMatchObject({ pot: 100, seatsFilled: 1 });

    await stop();
    expect(await balances()).toMatchObject({ ann: START, ben: START });
    await storage.close();
  });

  it("wherever the process dies as a seat is given up, stopping or not, everybody has their fee back, once", async () => {
    for (const stopping of [false, true]) {
      let finished = false;
      let deaths = 0;
      for (let statements = 0; !finished; statements += 1) {
        await schema.sql.query("TRUNCATE coin_ledger, mp_entry_holds, room_leases");
        await schema.sql.query("UPDATE coin_balances SET balance = $1", [START]);
        const server = await benGone();
        server.pool.mortality = statements;

        server.goes();
        await (stopping ? server.stop() : server.world.router.settled());
        finished = server.pool.statements < statements;
        deaths += finished ? 0 : 1;
        await server.storage.close();
        await nextProcess(server.world.timer.now());
        await nextProcess(server.world.timer.now() + LEASE_MS);

        expect(await balances(), `dead after ${statements} statements`).toMatchObject({ ann: START, ben: START });
        expect(await holds()).toEqual([]);
      }
      expect(deaths).toBeGreaterThan(4);
    }
  });
});
