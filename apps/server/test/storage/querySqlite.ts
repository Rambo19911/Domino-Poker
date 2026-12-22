import type { DatabaseSync } from "node:sqlite";

import type { SqliteStorage } from "../../src/storage/SqliteStorage.js";

/** Runs SQL on an open storage: a `:memory:` database cannot be opened a second time. */
export function querySqlite(storage: SqliteStorage, sql: string): readonly unknown[] {
  const { db } = storage as unknown as { readonly db: DatabaseSync };
  // The rows of node:sqlite have no prototype, which `toEqual` tells apart from a plain object.
  return db.prepare(sql).all().map((row) => ({ ...row }));
}
