import { randomBytes } from "node:crypto";

import { parsePublicKey, type PublicKey } from "@domino-poker/shared";
import type { Pool } from "pg";

/** A new account's public key: 128 random bits, nothing of the account in it. */
export function newPublicKey(): PublicKey {
  return storedPublicKey(randomBytes(16).toString("hex"));
}

/**
 * The rows of a read that shows accounts to others: each names one as `user_id` and carries
 * its `public_key`. An account registered by the release from before keys, after a rollback,
 * has none: it is given one, and the rows are read again. So no row comes without a key.
 */
export async function readKeyedRows(pool: Pool, sql: string, values: readonly unknown[]): Promise<readonly unknown[]> {
  const read = async (): Promise<readonly { readonly user_id: string; readonly public_key: string | null }[]> => (await pool.query(sql, [...values])).rows;
  const rows = await read();
  const keyless = rows.filter((row) => row.public_key === null).map((row) => row.user_id);
  if (keyless.length === 0) {
    return rows;
  }
  await pool.query(`UPDATE users SET public_key = replace(gen_random_uuid()::text, '-', '') WHERE id = ANY($1) AND public_key IS NULL`, [keyless]);
  return read();
}

/** A key as the database has it. Only this server writes the column, so anything else there is a fault. */
export function storedPublicKey(text: string): PublicKey {
  const key = parsePublicKey(text);
  if (key === null) {
    throw new Error("users.public_key holds something that is not a public key.");
  }
  return key;
}
