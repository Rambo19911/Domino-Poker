import type { cup } from "@domino-poker/shared";
import type { Pool } from "pg";
import { z } from "zod";

import { FORMER_PLAYER } from "../auth/AuthStore.js";
import { readKeyedRows } from "../storage/publicKey.js";
import { avatarOf, donationAmountColumn, integer, personColumns } from "./cupRows.js";

const countRow = z.object({ patrons: integer });
const patronRow = z.discriminatedUnion("gone", [
  z.object({ gone: z.literal(true), donated: donationAmountColumn }).transform((row): cup.GonePatron => ({ gone: true, name: FORMER_PLAYER, amount: row.donated })),
  z
    .object({ gone: z.literal(false), donated: donationAmountColumn, ...personColumns, username: z.string() })
    .transform((row): cup.Patron => ({ publicKey: row.public_key, name: row.username, avatar: avatarOf(row), amount: row.donated }))
]);

/**
 * Who has something in the fund of a cup, each account once: the first `limit`,
 * or all of them. The name is the one the account has now. No account is deleted
 * while a cup holds its donation, except by a release from before donations: such
 * a row is told without a key, and without the name it was given under.
 */
export async function readPatrons(pool: Pool, cupId: string, limit?: number): Promise<cup.TopPatrons | undefined> {
  // Without its account a row has the key '': `null` would say that the account still waits for one.
  const rows = await readKeyedRows(
    pool,
    `SELECT g.user_id, g.donated, COUNT(*) OVER () AS patrons, (u.id IS NULL) AS gone, u.username, u.avatar, u.updated_at AS avatar_version,
            CASE WHEN u.id IS NULL THEN '' ELSE u.public_key END AS public_key
       FROM (SELECT user_id, SUM(amount) AS donated, MIN(created_at) AS since
               FROM cup_donations WHERE cup_id = $1 AND state = 'confirmed' GROUP BY user_id) g
       LEFT JOIN users u ON u.id = g.user_id
      ORDER BY g.donated DESC, g.since, g.user_id
      LIMIT $2`,
    [cupId, limit ?? null]
  );
  return rows.length === 0 ? undefined : { count: countRow.parse(rows[0]).patrons, top: rows.map((row) => patronRow.parse(row)) };
}
