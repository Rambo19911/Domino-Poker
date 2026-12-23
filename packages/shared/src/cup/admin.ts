/**
 * What the owner, as admin, may do to a cup when something has gone wrong, and
 * why not. Pure: facts in, decisions out. The server reads the facts, asks here,
 * and writes what is decided behind a guard; the admin page shows the same
 * answers as its buttons, so a button is there exactly when the action is.
 *
 * None of these moves a coin. A cancelled cup is refunded, and a settlement
 * that waits is finished, by the settlement that every cup goes through
 * (`decideSettlement`); these only let it go on.
 */
import type { CupState } from "./lifecycle.js";
import { outage } from "./recovery.js";
import type { Settlement } from "./settle.js";

export const ADMIN_REFUSALS = [
  /** Resume: the cup is not stopped. */
  "cup_not_halted",
  /** Resume: no server conducts the cups now, so nobody would act on the stop being lifted. */
  "conductor_down",
  /** Cancel: the cup is paid; its money is where it belongs. */
  "cup_paid",
  /** Cancel: the cup is cancelled already. */
  "cup_cancelled",
  /** Cancel: the final is over and the cup is not stopped, so its prizes are being paid now. */
  "cup_being_paid",
  /** Cancel: a prize of the cup is in the ledger; a refund could never return every fee. */
  "prizes_in_ledger",
  /** Retry: the cup is neither finished nor cancelled, so it has no settlement. */
  "cup_not_settling",
  /** Retry: the cup is stopped, its numbers did not fit: resume it or cancel it first. */
  "cup_halted",
  /** Retry: the settlement waits for nothing; it goes on by itself. */
  "settlement_not_waiting"
] as const;
export type AdminRefusal = (typeof ADMIN_REFUSALS)[number];

export type AdminPermission = { readonly allowed: true } | { readonly allowed: false; readonly reason: AdminRefusal };

const ALLOWED: AdminPermission = { allowed: true };
const refuse = (reason: AdminRefusal): AdminPermission => ({ allowed: false, reason });

/**
 * Lifts the stop the conductor put on a cup whose numbers did not fit. The
 * conductor looks at the cup again on its next pass, and stops it again if the
 * numbers still do not fit. Only while a server conducts the cups: `aliveAt` is
 * the last instant one wrote that it was alive, and the outage must be over.
 */
export function decideResume(input: { readonly halted: string | null; readonly aliveAt: number | undefined; readonly now: number }): AdminPermission {
  if (input.halted === null) {
    return refuse("cup_not_halted");
  }
  return input.aliveAt !== undefined && outage(input.aliveAt, input.now) === "none" ? ALLOWED : refuse("conductor_down");
}

/**
 * Cancels a cup by hand, for an emergency: every fee it holds then goes back
 * through the settlement, and no prize is paid. A cup whose money is paid, or
 * on its way to the finalists, is not cancelled. A finished cup is only while
 * it is stopped: then the conductor pays nothing of it.
 */
export function decideAdminCancel(input: { readonly state: CupState; readonly halted: string | null; readonly prizesInLedger: number }): AdminPermission {
  const { state } = input;
  if (state === "paid") {
    return refuse("cup_paid");
  }
  if (state === "cancelled" || state === "refunded") {
    return refuse("cup_cancelled");
  }
  if (input.prizesInLedger > 0) {
    return refuse("prizes_in_ledger");
  }
  return state === "finished" && input.halted === null ? refuse("cup_being_paid") : ALLOWED;
}

/**
 * Tries a settlement that waits again now: registration's repair of the
 * registrations and donations that stopped half way, then one turn of the settlement.
 * `settlement` is what `decideSettlement` says of the cup's rows now.
 */
export function decideSettlementRetry(input: { readonly state: CupState; readonly halted: string | null; readonly settlement: Settlement | undefined }): AdminPermission {
  if (input.state !== "finished" && input.state !== "cancelled") {
    return refuse("cup_not_settling");
  }
  if (input.halted !== null) {
    return refuse("cup_halted");
  }
  return input.settlement?.kind === "wait" || input.settlement?.kind === "wait_donations" ? ALLOWED : refuse("settlement_not_waiting");
}

/** Accounts of a cup that logged in from an address another account of the cup did. */
export interface SharedIpFlag {
  /** The addresses it shares, in order. */
  readonly ips: readonly string[];
  /** The other accounts seen at any of them, in order. */
  readonly with: readonly string[];
  /** Those of them the draw put at one table with it, in any stage. */
  readonly sameTable: readonly string[];
}

/**
 * Flags the accounts of a cup that share an address with another account of
 * it (README decision 16). Only a flag for the admin: a shared address is no
 * proof (a family, a dormitory), so nothing is done with it, and the draw stays
 * the one the seed made. `logins` are the cup's accounts' addresses; `tables`
 * are the tables of the cup with the accounts seated at each.
 */
export function sharedIpFlags(input: {
  readonly logins: readonly { readonly userId: string; readonly ip: string }[];
  readonly tables: readonly { readonly stage: number; readonly tableNo: number; readonly userIds: readonly string[] }[];
}): Map<string, SharedIpFlag> {
  const byIp = new Map<string, Set<string>>();
  for (const { userId, ip } of input.logins) {
    byIp.set(ip, (byIp.get(ip) ?? new Set()).add(userId));
  }
  const flags = new Map<string, SharedIpFlag>();
  for (const userId of new Set(input.logins.map((login) => login.userId))) {
    const ips = [...byIp].filter(([, users]) => users.size > 1 && users.has(userId)).map(([ip]) => ip);
    if (ips.length === 0) {
      continue;
    }
    const others = [...new Set(ips.flatMap((ip) => [...byIp.get(ip)!]))].filter((other) => other !== userId).sort();
    const tables = input.tables.filter((table) => table.userIds.includes(userId));
    flags.set(userId, {
      ips: ips.sort(),
      with: others,
      sameTable: others.filter((other) => tables.some((table) => table.userIds.includes(other)))
    });
  }
  return flags;
}
