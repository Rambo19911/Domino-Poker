import { Pool, type PoolClient, type PoolConfig } from "pg";

import type { Script, Step } from "./script.js";

/**
 * Every pool of the server is opened here. PostgreSQL compiles a statement it takes for a
 * large one (JIT, on by default) each time it runs: with a player's card that took half a
 * second for a millisecond of reading, on tables whose sizes it had only guessed. All that
 * the game asks is small, so nothing is ever compiled.
 */
export function openPool(config: PoolConfig): Pool {
  // Not in the address's own `options`, which would then be lost. A connection is given out only after this.
  return new Pool({ ...config, onConnect: (client) => client.query("SET jit = off") });
}

/** One connection of a pool, for as long as somebody holds it. */
interface Held {
  query(sql: string): Promise<unknown>;
  release(): void;
}

/** `run` in one transaction. An error, or a result `keep` says no to, takes back all it did. */
export function inTransaction<T>(pool: Pool, run: (client: PoolClient) => Promise<T>, keep?: (result: T) => boolean): Promise<T>;
export function inTransaction<Client extends Held, T>(pool: { connect(): Promise<Client> }, run: (client: Client) => Promise<T>, keep?: (result: T) => boolean): Promise<T>;
export async function inTransaction<Client extends Held, T>(
  pool: { connect(): Promise<Client> },
  run: (client: Client) => Promise<T>,
  keep: (result: T) => boolean = () => true
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await run(client);
    await client.query(keep(result) ? "COMMIT" : "ROLLBACK");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/** A script from its first step to its answer. `take` does one step, in the transaction of the caller. */
export async function runSteps<T>(script: Script<T>, take: (step: Step) => Promise<unknown>): Promise<T> {
  let step = script.next();
  while (!step.done) step = script.next(await take(step.value));
  return step.value;
}
