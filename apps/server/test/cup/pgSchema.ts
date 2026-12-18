import { Client } from "pg";
import { describe } from "vitest";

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

let counter = 0;

export async function createTestSchema(prefix: string): Promise<TestSchema> {
  if (postgresUrl === undefined) {
    throw new Error("TEST_POSTGRES_DATABASE_URL is not set.");
  }
  counter += 1;
  const name = `${prefix}_${process.pid}_${Date.now()}_${counter}`;
  const sql = new Client({ connectionString: postgresUrl });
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
