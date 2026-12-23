/**
 * The Weekly Cup on the admin page: what `GET /admin/cup` answers, and the
 * texts the owner reads before and after an action. The server parses its
 * answer with a schema before it sends it (apps/server/src/cup/cupAdminView.ts);
 * these types are that schema's shape, and the server's contract test parses
 * this app's fixtures with it, so the two cannot drift apart unseen.
 *
 * Nothing here decides whether an action applies: the server says so for each
 * cup (`actions`), and refuses an action that does not, whatever a page shows.
 */

export type CupState = "registration" | "check_in" | "running" | "finished" | "paid" | "cancelled" | "refunded";
export type EntryState = "pending" | "registered" | "withdrawn" | "checked_in" | "no_show" | "playing" | "eliminated" | "finalist";
export type CupAction = "resume" | "cancel" | "retry-settlement";

export type Permission = { readonly allowed: true } | { readonly allowed: false; readonly reason: string };

export interface HeldFee {
  readonly userId: string;
  readonly attempt: number;
  readonly amount: number;
}

export interface HeldDonation {
  readonly userId: string;
  readonly donationId: string;
  readonly amount: number;
}

export interface Prize {
  readonly userId: string;
  readonly place: number;
  readonly amount: number;
}

export type Settlement =
  | { readonly kind: "pay"; readonly prizes: readonly Prize[] }
  | { readonly kind: "refund"; readonly fees: readonly HeldFee[] }
  | { readonly kind: "paid"; readonly pool: number; readonly prizes: readonly Prize[] }
  | { readonly kind: "refunded" }
  | { readonly kind: "wait"; readonly fees: readonly HeldFee[] }
  | { readonly kind: "wait_donations"; readonly donations: readonly HeldDonation[] }
  | { readonly kind: "stop"; readonly problem: string };

export interface CupStage {
  readonly index: number;
  readonly rule: "heats" | "top2" | "win" | "final";
  readonly players: number;
  readonly tables: number;
  readonly tablesDone: number;
  readonly rounds: number;
  readonly state: "pending" | "running" | "complete";
  readonly startsAt: number | null;
}

export interface LiveTable {
  readonly stage: number;
  readonly tableNo: number;
  readonly moment: "countdown" | "dealing" | "play" | "round_result" | "over";
  readonly round: number;
  readonly watchers: number;
  readonly paused: boolean;
  readonly stalled: { readonly on: string; readonly overdueMs: number } | null;
}

export interface CupEntry {
  readonly userId: string;
  readonly name: string;
  readonly state: EntryState;
  readonly attempt: number;
  readonly outStage: number | null;
  readonly finalPlace: number | null;
  readonly prize: number | null;
  readonly sharedIp: { readonly ips: readonly string[]; readonly with: readonly string[]; readonly sameTable: readonly string[] } | null;
}

export interface CupDonation {
  /** `null` once the account is deleted. */
  readonly userId: string | null;
  readonly donationId: string;
  readonly name: string;
  readonly amount: number;
  readonly state: "pending" | "confirmed" | "refunded";
  readonly at: number;
}

export interface CupDonations {
  readonly given: number;
  readonly inPool: number;
  readonly burned: number;
  readonly returned: number;
  readonly list: readonly CupDonation[];
}

export interface AdminCup {
  readonly id: string;
  readonly state: CupState;
  readonly localStart: string;
  readonly timeZone: string;
  readonly startsAt: number;
  readonly rev: number;
  readonly entryFee: number;
  readonly guarantee: number;
  readonly entries: number;
  readonly checkedIn: number;
  readonly noShows: number;
  readonly fieldSize: number | null;
  readonly prizePool: number;
  readonly prizes: readonly number[];
  readonly halted: string | null;
  readonly cancelReason: string | null;
  readonly seedCommitment: string | null;
  readonly seed: string | null;
  readonly money: { readonly feesHeld: number; readonly held: number; readonly refunded: number; readonly prizesPaid: number };
  /** Absent for a cup nobody has given to. */
  readonly donations?: CupDonations;
  readonly stages: readonly CupStage[];
  readonly live: readonly LiveTable[];
  readonly settlement: Settlement | null;
  readonly entryList: readonly CupEntry[];
  readonly actions: { readonly resume: Permission; readonly retrySettlement: Permission; readonly cancel: Permission };
}

export type EventKind = "stop" | "stall" | "failure" | "wait" | "recovery" | "info";

export interface AdminCupOverview {
  readonly now: number;
  readonly conductor: {
    readonly owner: string | null;
    readonly here: boolean;
    readonly aliveAt: number | null;
    readonly expiresAt: number | null;
    readonly outage: "none" | "paused" | "too_long";
  };
  readonly journal: {
    readonly since: number;
    readonly counts: Readonly<Record<Exclude<EventKind, "info">, number>>;
    readonly recent: readonly { readonly at: number; readonly kind: EventKind; readonly line: string; readonly repeats: number }[];
  };
  readonly cups: readonly AdminCup[];
}

/** What an action answers when it was done. */
export type ActionResult =
  | { readonly ok: true; readonly problem: string }
  | { readonly ok: true; readonly from: CupState; readonly fees: number; readonly amount: number; readonly donations?: { readonly count: number; readonly amount: number } }
  | { readonly ok: true; readonly waited: readonly HeldFee[]; readonly repairFailures: readonly string[]; readonly settlement: string };

// ---- words ----

export function coins(amount: number): string {
  return amount.toLocaleString("en-US");
}

const plural = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;

const REFUSALS: Readonly<Record<string, string>> = {
  cup_not_halted: "The cup is not stopped: there is nothing to resume.",
  conductor_down:
    "No server conducts the cups right now: its last heartbeat is over a minute old. Resume once the server is back, or the stop would be lifted with nobody to act on it.",
  cup_paid: "The cup is paid: its money is where it belongs, and it can no longer be cancelled.",
  cup_cancelled: "The cup is cancelled already.",
  cup_being_paid: "The final is over and the prizes are being paid now. A finished cup can be cancelled only while the server has stopped it.",
  prizes_in_ledger: "A prize of this cup is already in the ledger, so a refund could not return every fee. Look at the ledger before anything else.",
  cup_not_settling: "The cup is neither finished nor cancelled: it has no settlement to try again.",
  cup_halted: "The cup is stopped because its numbers did not fit. Resume it or cancel it first.",
  settlement_not_waiting: "The settlement is not waiting for anything: it goes on by itself.",
  cup_not_found: "There is no such cup.",
  cup_off: "The Weekly Challenge is off on this server (CUP_MODE=off)."
};

/** A refusal code of the cup's actions, in a sentence. */
export function refusalText(code: string): string {
  return REFUSALS[code] ?? `Refused by the server: ${code}.`;
}

/** The answer to deleting an account, in a sentence. */
export function deleteErrorText(error: string): string {
  if (error === "player_in_cup") {
    return (
      "This account cannot be deleted yet: it has an entry in a Weekly Challenge that has started and whose money is not settled, " +
      "or it has given to a cup whose money is not settled. " +
      "Its seat, its fee in the prize pool, its prize or its donation still need the account. " +
      "It can be deleted once that cup is paid or refunded, normally a few minutes after the final, or after the cup is cancelled."
    );
  }
  if (error === "player_not_found") {
    return "This player no longer exists.";
  }
  return `Failed: ${error}`;
}

export const STATE_LABELS: Readonly<Record<CupState, string>> = {
  registration: "Registration",
  check_in: "Check-in",
  running: "Running",
  finished: "Finished, paying",
  paid: "Paid",
  cancelled: "Cancelled, refunding",
  refunded: "Refunded"
};

export const OUTAGE_TEXT: Readonly<Record<AdminCupOverview["conductor"]["outage"], string>> = {
  none: "Alive",
  paused: "No heartbeat for over a minute: live tables are paused",
  too_long: "No heartbeat for over 10 minutes: a running cup is cancelled when a server is back"
};

const feeList = (fees: readonly HeldFee[], names: ReadonlyMap<string, string>): string =>
  fees.map((fee) => `${names.get(fee.userId) ?? fee.userId} (attempt ${fee.attempt}, ${coins(fee.amount)} coins)`).join(", ");

const donationList = (donations: readonly HeldDonation[], names: ReadonlyMap<string, string>): string =>
  donations.map((donation) => `${names.get(donation.userId) ?? donation.userId} (${coins(donation.amount)} coins)`).join(", ");

/** The names of a cup's accounts by id: of those that entered it and those that gave to it. */
export function namesOf(cup: AdminCup): ReadonlyMap<string, string> {
  const givers = (cup.donations?.list ?? []).flatMap(({ userId, name }): [string, string][] => (userId === null ? [] : [[userId, name]]));
  return new Map([...givers, ...cup.entryList.map((entry): [string, string] => [entry.userId, entry.name])]);
}

const sum = (amounts: readonly number[]): number => amounts.reduce((total, amount) => total + amount, 0);

/** What the settlement of a finished or cancelled cup says now. `names` by account id. */
export function settlementText(settlement: Settlement, names: ReadonlyMap<string, string>): string {
  switch (settlement.kind) {
    case "wait":
      return `Waiting for ${plural(settlement.fees.length, "fee", "fees")} held by ${settlement.fees.length === 1 ? "a registration" : "registrations"} that stopped half way: ${feeList(settlement.fees, names)}. No prize is paid until ${settlement.fees.length === 1 ? "it is" : "they are"} returned.`;
    case "wait_donations":
      return `Waiting for ${plural(settlement.donations.length, "donation", "donations")} to go back: ${donationList(settlement.donations, names)}. The cup is not settled until ${settlement.donations.length === 1 ? "it is" : "they are"} returned.`;
    case "pay":
      return `Due now: ${coins(sum(settlement.prizes.map((prize) => prize.amount)))} coins in prizes to the finalists.`;
    case "refund":
      return `Due now: ${plural(settlement.fees.length, "fee", "fees")}, ${coins(sum(settlement.fees.map((fee) => fee.amount)))} coins, to return.`;
    case "stop":
      return `The numbers do not fit: ${settlement.problem}.`;
    case "paid":
      return "Every prize is in the ledger: the cup is marked paid in the next pass.";
    case "refunded":
      return "Every fee is back: the cup is marked refunded in the next pass.";
  }
}

/** What a confirm dialog says before an action. */
export interface ActionPlan {
  readonly action: CupAction;
  readonly title: string;
  readonly body: readonly string[];
  readonly confirm: string;
  /** The action asks for a note for the audit log. */
  readonly needsNote: boolean;
  readonly danger: boolean;
}

const WHAT_STOPS: Readonly<Partial<Record<CupState, string>>> = {
  registration: "Registration closes and the cup does not start.",
  check_in: "Check-in closes and the cup does not start.",
  running: "Its live tables close at once; the games in progress do not count.",
  finished: "The result of the final is set aside."
};

export function actionPlan(cup: AdminCup, action: CupAction): ActionPlan {
  const names = namesOf(cup);
  if (action === "resume") {
    return {
      action,
      title: `Resume ${cup.id}?`,
      body: [
        `The server stopped this cup: ${cup.halted ?? "no reason was kept"}.`,
        "Lifting the stop lets the conductor look at the cup again in its next pass, within a few seconds. If the numbers still do not fit, it stops it again and says so in the log. No coin moves by this action.",
        "Fix the rows first: a stop lifted on unchanged rows only comes back."
      ],
      confirm: "Lift the stop",
      needsNote: false,
      danger: false
    };
  }
  if (action === "retry-settlement") {
    const { settlement } = cup;
    const fees = settlement?.kind === "wait" ? settlement.fees : [];
    const waitsFor =
      settlement?.kind === "wait_donations"
        ? `${plural(settlement.donations.length, "donation", "donations")}: ${donationList(settlement.donations, names)}`
        : `${plural(fees.length, "fee", "fees")}: ${feeList(fees, names)}`;
    return {
      action,
      title: `Try the settlement of ${cup.id} again?`,
      body: [
        `It waits for ${waitsFor}.`,
        `The server runs registration's repair for this cup now (each ${settlement?.kind === "wait_donations" ? "donation" : "fee"} is returned once, by its ledger key), then one turn of the settlement, which pays the prizes if every number fits. No coin moves any other way.`,
        "If the repair fails again, the cup keeps waiting and the server keeps trying by itself."
      ],
      confirm: "Try again",
      needsNote: false,
      danger: false
    };
  }
  const { feesHeld, held } = cup.money;
  const given = (cup.donations?.list ?? []).filter((donation) => donation.state !== "refunded");
  return {
    action,
    title: `Cancel ${cup.id}?`,
    body: [
      WHAT_STOPS[cup.state] ?? "",
      feesHeld === 0
        ? given.length === 0
          ? "The cup holds no fee: no coin moves."
          : "The cup holds no fee."
        : `${plural(feesHeld, "entry fee", "entry fees")}, ${coins(held)} coins in all, go back to the accounts that paid them${cup.noShows > 0 ? `, the ${cup.noShows} who did not check in included` : ""}. The server returns them in its next pass, each once, by its ledger key.`,
      given.length === 0
        ? ""
        : `${plural(given.length, "donation", "donations")}, ${coins(sum(given.map((donation) => donation.amount)))} coins in all, go back whole to the accounts that gave them, the burned half included.`,
      `No prize is paid, and the guarantee of ${coins(cup.guarantee)} coins is not paid out.`,
      "Players see the cup as cancelled. This cannot be undone."
    ].filter((line) => line !== ""),
    confirm: "Cancel the cup",
    needsNote: true,
    danger: true
  };
}

/** Whether the action got where it was meant to: a retry only when the cup is settled by it. */
export function actionReachedItsEnd(result: ActionResult): boolean {
  return !("settlement" in result) || result.settlement === "paid" || result.settlement === "refunded";
}

/** What the page says once an action was done. */
export function actionDoneText(action: CupAction, result: ActionResult): string {
  if (action === "resume") {
    return "The stop is lifted: the conductor looks at the cup again in its next pass.";
  }
  if ("fees" in result) {
    const { donations } = result;
    const also = donations === undefined ? "" : ` and ${plural(donations.count, "donation", "donations")}, ${coins(donations.amount)} coins,`;
    return `Cancelled. ${plural(result.fees, "fee", "fees")}, ${coins(result.amount)} coins,${also} go back in the conductor's next pass.`;
  }
  if (!("settlement" in result)) {
    return "Done.";
  }
  const where: Readonly<Record<string, string>> = {
    paid: "the cup is paid",
    refunded: "the cup is refunded",
    wait: "it still waits",
    wait_donations: "it still waits for donations to go back",
    pay: "prizes are still due",
    refund: "fees are still due",
    none: "another server had moved the cup on already"
  };
  const failures = result.repairFailures.length;
  const failed = result.settlement === "wait_donations" ? plural(failures, "registration or donation", "registrations or donations") : plural(failures, "registration", "registrations");
  return (
    `Settlement tried again: ${where[result.settlement] ?? result.settlement}.` +
    (failures > 0 ? ` The repair failed for ${failed} (${[...new Set(result.repairFailures)].join(", ")}); the server keeps trying.` : "")
  );
}
