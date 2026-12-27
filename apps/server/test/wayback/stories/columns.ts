import { expect } from "vitest";

import { story } from "../story.js";

/** The other stories press only some of the buttons. This one is about all the rest. */
export default story("every column of the live release", async function* (_live, rows) {
  const columns = () =>
    rows<{ in_table: string; column: string; must_be_given: boolean }>(`
      SELECT table_name AS in_table, table_name || '.' || column_name || ' ' || data_type || CASE is_nullable WHEN 'YES' THEN '' ELSE ' NOT NULL' END AS column,
             is_nullable = 'NO' AND column_default IS NULL AS must_be_given
        FROM information_schema.columns WHERE table_schema = 'public'`);
  const before = await columns();
  const known = new Set(before.map(({ column }) => column));
  const tables = new Set(before.map(({ in_table }) => in_table));

  for (const _turn of ["forward", "back", "forward again"]) {
    yield;
    const now = await columns();
    const there = new Set(now.map(({ column }) => column));
    expect([...known].filter((column) => !there.has(column)).join(", "), "gone or changed, and the live release may use it").toBe("");
    const unknown = now.filter(({ in_table, column, must_be_given }) => must_be_given && tables.has(in_table) && !known.has(column));
    expect(unknown.map(({ column }) => column).join(", "), "new without a default, so the live release can write no row").toBe("");
  }
});
