/**
 * The `ref` of every Weekly Cup ledger row (design: "Nauda"). The ledger applies
 * one `(userId, reason, ref)` once, so these two formats are what makes a fee, a
 * refund and a prize happen exactly once. They are built here and nowhere else.
 */

/**
 * `cup_entry` and `cup_refund` of one attempt: `<cupId>:<attempt>`. A registration
 * after a withdrawal is a new attempt, so it is a new fee and not a no-op.
 */
export function entryRef(cupId: string, attempt: number): string {
  return `${cupId}:${attempt}`;
}

/** `cup_prize`: `<cupId>`. One prize per account per cup. */
export function prizeRef(cupId: string): string {
  return cupId;
}

/** The attempt a `cup_entry` or `cup_refund` row of `cupId` is for: `entryRef` read backwards. */
export function attemptOf(cupId: string, ref: string): number {
  const attempt = Number(ref.slice(cupId.length + 1));
  if (!Number.isInteger(attempt) || ref !== entryRef(cupId, attempt) || attempt < 1) {
    throw new Error(`"${ref}" is not the key of an entry fee of ${cupId}.`);
  }
  return attempt;
}

/**
 * Which rows of `coin_ledger` belong to the cup whose id is `$1`, in SQL: its
 * fees and refunds by any attempt, and its prizes. Kept beside the two formats
 * above because it must pick exactly the rows they key.
 */
export const CUP_LEDGER_SQL = "((reason IN ('cup_entry', 'cup_refund') AND starts_with(ref, $1 || ':')) OR (reason = 'cup_prize' AND ref = $1))";

/**
 * `entryRef` of the current attempt of a `cup_entries` row aliased `e`, in SQL.
 * Kept beside `entryRef` because it must give the same text.
 */
export const ENTRY_REF_SQL = "e.cup_id || ':' || e.attempt";
