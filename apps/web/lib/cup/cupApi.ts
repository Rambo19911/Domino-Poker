import { cupErrorCodes, type cup, type CupErrorCode } from "@domino-poker/shared";

import { jsonInit, requestJson, type AuthResult } from "../auth/authApi";

/**
 * The cup's HTTP routes, and the place their answers are checked.
 *
 *   GET  /cup/current    the cup; with a token also the account's part
 *   POST /cup/register | /cup/withdraw | /cup/check-in    { cupId }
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

export type CupCommandAnswer = CupLoad | { readonly kind: "refused"; readonly code: CupErrorCode };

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
  if (!result.ok && isCupErrorCode(result.error)) {
    return { kind: "refused", code: result.error };
  }
  return loadOf(result);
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

function isCupErrorCode(code: string): code is CupErrorCode {
  return (cupErrorCodes as readonly string[]).includes(code);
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
  return isListOf(summary.prizes, isNumber) && (summary.cancelReason === null || typeof summary.cancelReason === "string");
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
  return entryOk && lastOk && ["register", "withdraw", "checkIn"].every((name) => isPermission(actions[name]));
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
