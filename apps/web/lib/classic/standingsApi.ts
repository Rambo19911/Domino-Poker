import type { Rules } from "@domino-poker/core/classic";
import { classic } from "@domino-poker/shared";

import { jsonInit, requestJson } from "../auth/authApi";

/**
 * Classic Domino's standings, and the place their answers are checked:
 *
 *   GET /classic/leaderboard      the rated table (J21), for anyone
 *   GET /classic/stats/me         the signed-in account's own Classic statistics
 *
 * All Fives keeps its own under the same two paths, asked for with `?rules=fives`.
 * Both are parsed with the schemas the server builds them by. Whatever is not
 * such a body (no connection, an error, a server without Classic Domino, a
 * malformed answer) is one thing to the screen: the numbers did not come.
 */
export type StandingsRead<T> = { readonly kind: "ready"; readonly data: T } | { readonly kind: "failed" };

/** What a schema makes of a body: `safeParse`, as zod has it. */
interface Parser<T> {
  safeParse(body: unknown): { readonly success: true; readonly data: T } | { readonly success: false };
}

async function read<T>(path: string, schema: Parser<T>, token?: string): Promise<StandingsRead<T>> {
  const result = await requestJson<unknown>(path, jsonInit("GET", undefined, token));
  if (!result.ok) return { kind: "failed" };
  const parsed = schema.safeParse(result.data);
  return parsed.success ? { kind: "ready", data: parsed.data } : { kind: "failed" };
}

/** Classic Domino goes unnamed: a server without All Fives is asked as it always was. */
const ofGame = (path: string, rules: Rules): string => (rules === "classic" ? path : `${path}?rules=${rules}`);

export function fetchClassicLeaderboard(rules: Rules = "classic"): Promise<StandingsRead<classic.ClassicLeaderboardEntry[]>> {
  return read(ofGame("/classic/leaderboard", rules), classic.classicLeaderboardSchema);
}

export function fetchClassicStats(token: string | undefined, rules: Rules = "classic"): Promise<StandingsRead<classic.ClassicStats>> {
  return read(ofGame("/classic/stats/me", rules), classic.classicStatsSchema, token);
}
