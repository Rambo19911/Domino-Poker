import { afterEach, beforeEach, expect, it } from "vitest";

import { openPool } from "../../src/storage/pgPool.js";
import { createTestSchema, describeIfPostgres, type TestSchema } from "../cup/pgSchema.js";

describeIfPostgres("a pool of the server", () => {
  let schema: TestSchema;
  beforeEach(async () => {
    schema = await createTestSchema("pool");
  });
  afterEach(() => schema.drop());

  it("never has a statement compiled, however large PostgreSQL takes it for", async () => {
    const pool = openPool({ connectionString: schema.url, max: 2 });
    try {
      // Two at the same time, so on two connections.
      const plans = await Promise.all(
        [1, 2].map(async () => {
          const connection = await pool.connect();
          await connection.query("SET jit_above_cost = 0");
          const { rows } = await connection.query<{ readonly "QUERY PLAN": readonly object[] }>("EXPLAIN (ANALYZE, FORMAT JSON) SELECT sum(n) FROM generate_series(1, 9) n WHERE n > 2");
          return { release: () => connection.release(), plan: rows[0]!["QUERY PLAN"][0]! };
        })
      );
      for (const { release } of plans) release();
      for (const { plan } of plans) expect(plan).not.toHaveProperty("JIT");
      // What the address itself asks for is kept.
      const path = await pool.query<{ readonly search_path: string }>("SHOW search_path");
      expect(path.rows[0]!.search_path).toContain("pool_");
    } finally {
      await pool.end();
    }
  });
});
