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

/**
 * `entryRef` of the current attempt of a `cup_entries` row aliased `e`, in SQL.
 * Kept beside `entryRef` because it must give the same text.
 */
export const ENTRY_REF_SQL = "e.cup_id || ':' || e.attempt";
