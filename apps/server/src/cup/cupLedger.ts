import type { cup } from "@domino-poker/shared";
import { z } from "zod";

import { integer } from "./cupRows.js";

/**
 * The `ref` of every Weekly Cup ledger row (design: "Nauda"). The ledger applies
 * one `(userId, reason, ref)` once, so these three formats are what makes a fee, a
 * donation, a refund and a prize happen exactly once. They are built here and
 * nowhere else, and here a cup's ledger rows are read back.
 */

/**
 * `cup_entry` and `cup_refund` of one attempt: `<cupId>:<attempt>`. A registration
 * after a withdrawal is a new attempt, so it is a new fee and not a no-op.
 */
export function entryRef(cupId: string, attempt: number): string {
  return `${cupId}:${attempt}`;
}

/** `cup_donation` and `cup_donation_refund` of one donation: `<cupId>:<donationId>`. */
export function donationRef(cupId: string, donationId: string): string {
  return `${cupId}:${donationId}`;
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

/** The donation a `cup_donation` or `cup_donation_refund` row of `cupId` is for: `donationRef` read backwards. */
export function donationIdOf(cupId: string, ref: string): string {
  const id = ref.slice(cupId.length + 1);
  if (id === "" || ref !== donationRef(cupId, id)) {
    throw new Error(`"${ref}" is not the key of a donation to ${cupId}.`);
  }
  return id;
}

type CupReason = cup.CupLedgerRow["reason"];

/** Every reason of a cup's ledger rows, and whether its `ref` is the cup's id or starts with it. One that is not here does not compile. */
const REF_FORM: Readonly<Record<CupReason, "starts_with_cup" | "is_cup">> = {
  cup_entry: "starts_with_cup",
  cup_refund: "starts_with_cup",
  cup_donation: "starts_with_cup",
  cup_donation_refund: "starts_with_cup",
  cup_prize: "is_cup"
};
const REASONS = Object.keys(REF_FORM) as [CupReason, ...CupReason[]];
const reasonsSql = (form: "starts_with_cup" | "is_cup"): string =>
  REASONS.filter((reason) => REF_FORM[reason] === form)
    .map((reason) => `'${reason}'`)
    .join(", ");

/**
 * Which rows of `coin_ledger` belong to the cup whose id is `$1`, in SQL: its
 * fees and donations, their refunds, and its prizes. Kept beside the formats
 * above because it must pick exactly the rows they key.
 */
export const CUP_LEDGER_SQL = `((reason IN (${reasonsSql("starts_with_cup")}) AND starts_with(ref, $1 || ':')) OR (reason IN (${reasonsSql("is_cup")}) AND ref = $1))`;

const ledgerRow = z.object({ user_id: z.string(), reason: z.enum(REASONS), ref: z.string(), delta: integer });

/** A row of `coin_ledger` that `CUP_LEDGER_SQL` picked for `cupId`, as the settlement reads it. */
export function cupLedgerRow(cupId: string, raw: unknown): cup.CupLedgerRow {
  const { user_id: userId, reason, ref, delta } = ledgerRow.parse(raw);
  switch (reason) {
    case "cup_entry":
    case "cup_refund":
      return { reason, userId, attempt: attemptOf(cupId, ref), delta };
    case "cup_donation":
    case "cup_donation_refund":
      return { reason, userId, donationId: donationIdOf(cupId, ref), delta };
    case "cup_prize":
      return { reason, userId, delta };
  }
}

/**
 * `entryRef` of the current attempt of a `cup_entries` row aliased `e`, in SQL.
 * Kept beside `entryRef` because it must give the same text.
 */
export const ENTRY_REF_SQL = "e.cup_id || ':' || e.attempt";

/** `donationRef` of a `cup_donations` row aliased `d`, in SQL. Kept beside `donationRef` because it must give the same text. */
export const DONATION_REF_SQL = "d.cup_id || ':' || d.id";
