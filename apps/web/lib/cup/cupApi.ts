import { cupDonationErrorCodes, cupErrorCodes, type cup, type CupDonationErrorCode, type CupErrorCode } from "@domino-poker/shared";

import { jsonInit, requestJson, type AuthResult } from "../auth/authApi";
import { ONCE_MORE_MS, retryUnanswered } from "../auth/retryUnanswered";

/**
 * The cup's HTTP routes, and the place their answers are checked.
 *
 *   GET  /cup/current    the cup; with a token also the account's part
 *   GET  /cup/patrons    everyone who gave to the cup
 *   POST /cup/register | /cup/withdraw | /cup/check-in    { cupId }
 *   POST /cup/donate     { cupId, amount, donationId }
 *
 * A server with the cup switched off answers 404: that is "no cup here", not
 * an error. A command the cup refuses answers a `CUP_*` code and no view.
 */

export type CupCommand = "register" | "withdraw" | "check-in";

/** Why a request brought nothing: no connection, a session that ended, too many requests, or a server error. */
export type CupFailure = "offline" | "signed_out" | "rate_limited" | "server";

export type CupLoad =
  | { readonly kind: "view"; readonly view: cup.CupView }
  | { readonly kind: "absent" }
  | { readonly kind: "failed"; readonly failure: CupFailure };

/** The view after it, or why the cup refused. */
export type CupAnswer<Code> = CupLoad | { readonly kind: "refused"; readonly code: Code };
export type CupCommandAnswer = CupAnswer<CupErrorCode>;

/** Coins given to the prizes. Sent again under the same id it is the same gift. */
export interface CupDonation {
  readonly cupId: string;
  readonly amount: number;
  readonly donationId: string;
}

/** With a token the server has stopped accepting, the cup is still shown, as a guest sees it. */
export async function fetchCup(token: string | undefined): Promise<CupLoad> {
  const answer = loadOf(await requestJson<unknown>("/cup/current", jsonInit("GET", undefined, token)));
  if (token !== undefined && answer.kind === "failed" && answer.failure === "signed_out") {
    return fetchCup(undefined);
  }
  return answer;
}

export async function sendCupCommand(command: CupCommand, cupId: string, token: string): Promise<CupCommandAnswer> {
  const result = await requestJson<unknown>(`/cup/${command}`, jsonInit("POST", { cupId }, token));
  return answerOf(result, cupErrorCodes);
}

/** Asked once more by itself when nobody answers. */
export async function sendCupDonation(donation: CupDonation, token: string): Promise<CupAnswer<CupDonationErrorCode>> {
  const init = jsonInit("POST", donation, token);
  return answerOf(await retryUnanswered(() => requestJson<unknown>("/cup/donate", init), ONCE_MORE_MS), cupDonationErrorCodes);
}

/** Everyone who gave to the cup the server has now; null when it did not say. */
export async function fetchCupPatrons(): Promise<cup.PatronList | null> {
  const result = await requestJson<unknown>("/cup/patrons", jsonInit("GET"));
  return result.ok && isPatronList(result.data) ? result.data : null;
}

function answerOf<Code extends string>(result: AuthResult<unknown>, codes: readonly Code[]): CupAnswer<Code> {
  const code = result.ok ? undefined : codes.find((known) => known === result.error);
  return code === undefined ? loadOf(result) : { kind: "refused", code };
}

function loadOf(result: AuthResult<unknown>): CupLoad {
  if (result.ok) {
    return isCupView(result.data) ? { kind: "view", view: result.data } : { kind: "failed", failure: "server" };
  }
  if (result.status === 404) {
    return { kind: "absent" };
  }
  return { kind: "failed", failure: failureOf(result.status) };
}

function failureOf(status: number): CupFailure {
  if (status === 0) return "offline";
  if (status === 401) return "signed_out";
  return status === 429 ? "rate_limited" : "server";
}

const CUP_STATES: readonly string[] = [
  "registration",
  "check_in",
  "running",
  "finished",
  "paid",
  "cancelled",
  "refunded"
] satisfies readonly cup.CupState[];

const CUP_NUMBERS = ["startsAt", "checkInOpensAt", "entryFee", "guarantee", "entries", "checkedIn", "prizePool"] as const;

/**
 * The shape the cup's screens rely on. Fields this client does not know are let
 * through untouched, so the server may add to the view; so are a cancel reason
 * and a word about the account that a later server may add, which the model
 * leaves out.
 */
function isCupView(data: unknown): data is cup.CupView {
  if (!isRecord(data) || typeof data.now !== "number" || !isSummary(data.cup)) {
    return false;
  }
  return (data.last === undefined || isSettledCup(data.last)) && (data.me === undefined || isAccountPart(data.me));
}

export function isSummary(summary: unknown): summary is cup.CupSummary {
  if (!isRecord(summary) || typeof summary.id !== "string") {
    return false;
  }
  if (typeof summary.state !== "string" || !CUP_STATES.includes(summary.state)) {
    return false;
  }
  if (!CUP_NUMBERS.every((name) => typeof summary[name] === "number")) {
    return false;
  }
  if (!(summary.donated === undefined || isNumber(summary.donated)) || !(summary.patrons === undefined || isTopPatrons(summary.patrons))) {
    return false;
  }
  return isListOf(summary.prizes, isNumber) && (summary.cancelReason === null || typeof summary.cancelReason === "string");
}

function isTopPatrons(patrons: unknown): boolean {
  return isRecord(patrons) && isNumber(patrons.count) && isListOf(patrons.top, isPatron);
}

function isPatronList(data: unknown): data is cup.PatronList {
  return isRecord(data) && typeof data.cupId === "string" && isListOf(data.patrons, isPatron);
}

function isPatron(patron: unknown): boolean {
  if (!isRecord(patron) || typeof patron.name !== "string" || !isNumber(patron.amount)) return false;
  return patron.gone === true || (typeof patron.publicKey === "string" && typeof patron.avatar === "string");
}

/** A cup that is over: paid with the places of its final, or refunded with the reason it was cancelled for. */
export function isSettledCup(last: unknown): last is cup.SettledCup {
  if (!isRecord(last) || typeof last.id !== "string" || !isNumber(last.startsAt) || !isNumber(last.fieldSize)) {
    return false;
  }
  if (last.state === "paid") {
    return isNumber(last.prizePool) && isListOf(last.places, isPlace);
  }
  return last.state === "refunded" && typeof last.cancelReason === "string";
}

function isPlace(place: unknown): boolean {
  return isRecord(place) && isNumber(place.place) && typeof place.name === "string" && isNumber(place.prize);
}

export function isAccountPart(me: unknown): me is cup.CupAccountView {
  if (!isRecord(me) || typeof me.balance !== "number" || !isRecord(me.actions)) {
    return false;
  }
  const actions = me.actions;
  const entryOk = me.entry === null || (isRecord(me.entry) && typeof me.entry.state === "string");
  const lastOk = me.last === undefined || isSettledEntry(me.last);
  const donateOk = (actions.donate === undefined || isPermission(actions.donate)) && (me.donated === undefined || isNumber(me.donated));
  return entryOk && lastOk && donateOk && ["register", "withdraw", "checkIn"].every((name) => isPermission(actions[name]));
}

/** What the last cup meant to the account. A kind this client knows must carry what that kind carries. */
function isSettledEntry(mine: unknown): boolean {
  if (!isRecord(mine) || typeof mine.kind !== "string") {
    return false;
  }
  switch (mine.kind) {
    case "finalist":
      return isNumber(mine.place) && isNumber(mine.prize);
    case "eliminated":
      return isNumber(mine.stage);
    case "refunded":
      return isNumber(mine.amount);
    default:
      return true;
  }
}

function isPermission(value: unknown): boolean {
  return isRecord(value) && (value.allowed === true || (value.allowed === false && typeof value.reason === "string"));
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function isNumber(value: unknown): value is number {
  return typeof value === "number";
}

export function isListOf(value: unknown, isItem: (item: unknown) => boolean): value is unknown[] {
  return Array.isArray(value) && value.every(isItem);
}
