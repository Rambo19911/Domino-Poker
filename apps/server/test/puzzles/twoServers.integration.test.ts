import { afterEach, beforeEach, expect, it } from "vitest";

import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { PuzzleStore } from "../../src/storage/PuzzleStore.js";
import { createTestSchema, describeIfPostgres, untilSomebodyWaitsFor, type TestSchema } from "../cup/pgSchema.js";
import { somePuzzle } from "./somePuzzle.js";

/** What SQLite cannot show: there one transaction ends before the next begins. */
describeIfPostgres("a day drawn by two servers at once", () => {
  let schema: TestSchema;
  let storage: PostgresStorage;

  beforeEach(async () => {
    schema = await createTestSchema("puzzles");
    storage = await PostgresStorage.open(schema.url);
  });

  afterEach(async () => {
    await storage.close();
    await schema.drop();
  });

  it("is that of the first, also when the second would have drawn others", async () => {
    const puzzles = new PuzzleStore(storage);
    await puzzles.add([1, 2, 3, 4, 5, 6].map((n) => ({ puzzle: somePuzzle(n), practice: false })), 1, 1);
    // The first one saw a stock without the first three.
    await schema.sql.query("BEGIN");
    for (const nth of [1, 2, 3]) await schema.sql.query("INSERT INTO puzzle_days (day, nth, puzzle_id) VALUES ('20270130', $1, $2)", [nth, somePuzzle(nth + 3).id]);

    const second = puzzles.day("20270130");
    await untilSomebodyWaitsFor(schema.sql);
    await schema.sql.query("COMMIT");

    expect(await second).toEqual([somePuzzle(4), somePuzzle(5), somePuzzle(6)]);
    expect(await puzzles.day("20270130")).toEqual(await second);
  });
});
