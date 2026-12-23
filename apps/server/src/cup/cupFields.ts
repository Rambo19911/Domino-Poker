import { cup } from "@domino-poker/shared";
import type { Pool } from "pg";
import { z } from "zod";

import { donationAmountColumn, integer } from "./cupRows.js";

/** States of an entry that came to the start: from the draw on it plays, is out, or is a finalist. */
const PRESENT_STATES = "'checked_in', 'playing', 'eliminated', 'finalist'";
/** States of an entry whose fee the cup holds: those that came, and those who did not check in. The rule's own list, as SQL. */
const PAID_STATES = cup.FEE_HELD_STATES.map((state) => `'${state}'`).join(", ");

const fieldRow = z.object({
  id: z.string(),
  entry_fee: integer,
  guarantee: integer,
  field_size: integer.nullable(),
  entries: integer,
  checked_in: integer,
  final_place: integer.nullable(),
  prize: integer.nullable(),
  donated: donationAmountColumn.nullable()
});

/**
 * How many hold a place in each cup, how many of them came, and what was donated
 * and is in its fund: every fund that is shown is made of these. An account
 * that is deleted once its cup is settled takes its entry with it, and the cup
 * stays as big as it was: the row of a drawn cup keeps its field, the prize of
 * any finalist who is left tells how many had paid, and a donation stays.
 *
 * What nothing left tells is not made up: a cup cancelled before its draw, and
 * the no-shows of a cup without a single finalist, are counted by who is left.
 */
export async function readFields(pool: Pool, cupIds: readonly string[]): Promise<ReadonlyMap<string, cup.FieldCounts>> {
  const result = await pool.query(
    `SELECT c.id, c.entry_fee, c.guarantee, c.field_size, n.entries, n.checked_in, f.final_place, f.prize,
            (SELECT SUM(amount) FROM cup_donations WHERE cup_id = c.id AND state = 'confirmed') AS donated
       FROM cups c
       CROSS JOIN LATERAL (SELECT COUNT(*) FILTER (WHERE state IN (${PAID_STATES})) AS entries,
                                  COUNT(*) FILTER (WHERE state IN (${PRESENT_STATES})) AS checked_in
                             FROM cup_entries WHERE cup_id = c.id) n
       LEFT JOIN LATERAL (SELECT final_place, prize FROM cup_entries
                           WHERE cup_id = c.id AND prize IS NOT NULL ORDER BY final_place LIMIT 1) f ON TRUE
      WHERE c.id = ANY($1)`,
    [cupIds]
  );
  return new Map(
    result.rows.map((raw) => {
      const row = fieldRow.parse(raw);
      const checkedIn = row.field_size ?? row.checked_in;
      const known = checkedIn + row.entries - row.checked_in;
      const paidOut = row.final_place === null || row.prize === null ? undefined : { place: row.final_place, amount: row.prize };
      const donated = row.donated ?? undefined;
      const entries = cup.paidEntries(known, paidOut, { entryFee: row.entry_fee, guarantee: row.guarantee }, donated);
      return [row.id, { entries, checkedIn, ...(donated !== undefined ? { donated } : {}) }];
    })
  );
}
