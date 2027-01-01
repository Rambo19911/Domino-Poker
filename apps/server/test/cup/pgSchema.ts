import { Client } from "pg";
import { describe, expect, vi } from "vitest";

/**
 * A private PostgreSQL schema per test, like the other integration tests of the
 * storage layer. Set `TEST_POSTGRES_DATABASE_URL` (`npm run test:postgres:docker`
 * does); without it the suites that need PostgreSQL are skipped.
 */
export const postgresUrl = process.env.TEST_POSTGRES_DATABASE_URL?.trim();
export const describeIfPostgres = postgresUrl ? describe : describe.skip;

export interface TestSchema {
  /** Connection string whose connections see only this schema. */
  readonly url: string;
  /** One connection inside the schema, for the test's own reads and writes. */
  readonly sql: Client;
  drop(): Promise<void>;
}

/** Resolves when somebody else waits for what `holder` has locked in the transaction it has open. */
export function untilSomebodyWaitsFor(holder: Client): Promise<void> {
  return vi.waitFor(async () => {
    // Within a transaction the list would stay as it was first read.
    await holder.query("SELECT pg_stat_clear_snapshot()");
    const { rowCount } = await holder.query("SELECT 1 FROM pg_stat_activity WHERE pg_backend_pid() = ANY (pg_blocking_pids(pid))");
    expect(rowCount, "nobody waits for the lock").toBeGreaterThan(0);
  }, 20_000);
}

/** A connection that several parts of a test ask at once: each question waits for the answer before it. `pg` 9 does not put them in line any more. */
export function oneByOne(client: Client): Client {
  const ask = client.query.bind(client) as (...question: readonly unknown[]) => Promise<unknown>;
  let last: Promise<unknown> = Promise.resolve();
  client.query = ((...question: readonly unknown[]) => {
    const answer = last.then(() => ask(...question));
    last = answer.catch(() => undefined);
    return answer;
  }) as Client["query"];
  return client;
}

let counter = 0;

export async function createTestSchema(prefix: string): Promise<TestSchema> {
  if (postgresUrl === undefined) {
    throw new Error("TEST_POSTGRES_DATABASE_URL is not set.");
  }
  counter += 1;
  const name = `${prefix}_${process.pid}_${Date.now()}_${counter}`;
  const sql = oneByOne(new Client({ connectionString: postgresUrl }));
  await sql.connect();
  await sql.query(`CREATE SCHEMA "${name}"`);
  await sql.query(`SET search_path TO "${name}"`);
  const url = new URL(postgresUrl);
  url.searchParams.set("options", `-c search_path=${name}`);
  return {
    url: url.toString(),
    sql,
    drop: async () => {
      await sql.query(`DROP SCHEMA IF EXISTS "${name}" CASCADE`);
      await sql.end();
    }
  };
}
