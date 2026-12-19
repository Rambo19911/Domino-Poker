import { createServer, type Server, type Socket } from "node:net";

import { Client } from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LEASE_TTL_MS } from "../../src/cup/CupConductor.js";
import { CONNECT_TIMEOUT_MS, PostgresCupStore, QUERY_TIMEOUT_MS } from "../../src/cup/PostgresCupStore.js";
import { describeIfPostgres } from "./pgSchema.js";
import { PlayWorld } from "./playWorld.js";

// Plays many fake-clock steps against a real database: vitest's 5 s default times it out on a loaded machine.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

/**
 * A database that does not answer: the conductor's call fails, in real time,
 * well inside the lease, instead of hanging for ever. Then the tables are
 * paused and another server may take over, as when the database is gone.
 */

const lease = (store: PostgresCupStore): Promise<unknown> => store.play.lease({ owner: "hung", now: Date.now(), ttlMs: LEASE_TTL_MS });

/** How long `work` took to fail, in real milliseconds. */
async function failsAfter(work: () => Promise<unknown>): Promise<number> {
  const began = performance.now();
  await expect(work()).rejects.toThrow();
  return performance.now() - began;
}

describe("Weekly Cup: a database that takes the connection and never answers", () => {
  let server: Server | undefined;
  const sockets: Socket[] = [];

  afterEach(async () => {
    sockets.forEach((socket) => socket.destroy());
    await new Promise((resolve) => server?.close(resolve));
  });

  it("fails the renewal of the lease after the connect timeout, inside the lease", async () => {
    server = createServer((socket) => void sockets.push(socket));
    await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as { port: number };
    const store = PostgresCupStore.open(`postgres://nobody:nothing@127.0.0.1:${port}/nowhere`);
    try {
      const took = await failsAfter(() => lease(store));
      expect(took).toBeGreaterThanOrEqual(CONNECT_TIMEOUT_MS - 100);
      expect(took).toBeLessThan(LEASE_TTL_MS);
    } finally {
      await store.close().catch(() => undefined);
    }
  }, 30_000);
});

describeIfPostgres("Weekly Cup: a database whose row is held by someone else (real PostgreSQL)", () => {
  it("fails the renewal of the lease after the query timeout, inside the lease", async () => {
    const world = await PlayWorld.open();
    const holder = new Client({ connectionString: world.schema.url });
    await holder.connect();
    const store = PostgresCupStore.open(world.schema.url);
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT * FROM cup_conductor FOR UPDATE");
      const took = await failsAfter(() => lease(store));
      expect(took).toBeGreaterThanOrEqual(QUERY_TIMEOUT_MS - 100);
      expect(took).toBeLessThan(LEASE_TTL_MS);
    } finally {
      await holder.query("ROLLBACK");
      await holder.end();
      await store.close().catch(() => undefined);
      await world.close();
    }
  }, 30_000);
});
