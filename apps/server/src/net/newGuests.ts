import type { Clock } from "../timers/TurnTimerScheduler.js";
import { networkOf } from "./ipAddress.js";
import { createTokenBucket, takeToken, type TokenBucket } from "./tokenBucket.js";

const HOUR_MS = 60 * 60_000;

/** So many addresses are remembered; then the one that has been quiet longest is forgotten, and counts from the start again. */
export const REMEMBERED_ADDRESSES = 10_000;

/**
 * Whether one more new guest may come from an address, or one more new session of an account be made, which counts them. `perHour` may come at once, and then one more
 * after each such part of an hour, so that an address that has had too many is not shut for the whole of it. An address
 * that is not known is never counted: everybody would stand behind it. Each server counts for itself.
 */
export function limitNewGuests(perHour: number, clock: Clock): (whose: string | undefined) => boolean {
  const budgets = new Map<string, TokenBucket>();
  return (whose) => {
    if (whose === undefined) return true;
    const key = networkOf(whose);
    const budget = budgets.get(key) ?? createTokenBucket(perHour, clock());
    // The last of the map is the one heard of last.
    budgets.delete(key);
    budgets.set(key, budget);
    if (budgets.size > REMEMBERED_ADDRESSES) budgets.delete(budgets.keys().next().value!);
    return takeToken(budget, clock(), perHour, HOUR_MS / perHour);
  };
}
