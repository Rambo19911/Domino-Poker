import type { IncomingMessage, ServerResponse } from "node:http";

import type { Rules } from "@domino-poker/core/classic";
import { classic } from "@domino-poker/shared";
import { z } from "zod";

import type { AuthService } from "../auth/AuthService.js";
import { failureKind } from "../cup/failureKind.js";
import { applyCors, bearerToken, clientIp, writeJson } from "../http/httpUtils.js";
import { RateLimiter } from "../http/rateLimiter.js";
import type { Clock } from "../timers/TurnTimerScheduler.js";
import { rulesSchema, type ClassicStandings } from "./classicStandings.js";

/**
 * Classic Domino's HTTP reads (design 02, `classicRoutes.ts`). Mounted only
 * with `CLASSIC_MODE=on`; with it off every `/classic/` path is 404.
 *
 *   GET /classic/leaderboard?limit=N   the leaderboard (J21), N in 1..100, 100 without it
 *   GET /classic/stats/me              the signed-in account's own Classic statistics
 *
 * Both take `rules=classic|fives`, the game that is read; without it, Classic.
 *
 * The leaderboard is public. An account's statistics are for the account
 * alone, since it may hide them: there is no route to another's. Neither is
 * ever cached (`no-store`), so a match that just ended shows at once. Errors
 * are codes in the style of the other routes: `invalid_input` (400),
 * `unauthorized` (401), `not_found` (404), `rate_limited` (429),
 * `internal_error` (500). The bodies
 * are `classic.classicLeaderboardSchema` and `classic.classicStatsSchema`.
 */

export type ClassicHandler = (request: IncomingMessage, response: ServerResponse) => Promise<boolean>;

export interface ClassicRoutesOptions {
  readonly auth: Pick<AuthService, "resolveToken">;
  readonly standings: ClassicStandings;
  readonly webOrigins: readonly string[];
  readonly clock: Clock;
  readonly dev: boolean;
  readonly trustProxy: boolean;
  /** Reads per address in `WINDOW_MS`, both routes together. */
  readonly limits?: { readonly reads: number };
}

/** As MP's public leaderboard: generous for a browser, a stop for a scraper. */
const DEFAULT_LIMITS = { reads: 100 } as const;
const WINDOW_MS = 15 * 60_000;

const LEADERBOARD = "/classic/leaderboard";
const OWN_STATS = "/classic/stats/me";

const limitParam = z
  .string()
  .regex(/^\d+$/u)
  .transform(Number)
  .pipe(z.number().int().min(1).max(classic.CLASSIC_LEADERBOARD_MAX));

type Answer = { readonly status: number; readonly body: unknown };

const INVALID: Answer = { status: 400, body: { error: "invalid_input" } };
const UNAUTHORIZED: Answer = { status: 401, body: { error: "unauthorized" } };
const NOT_FOUND: Answer = { status: 404, body: { error: "not_found" } };

export function createClassicHandler(options: ClassicRoutesOptions): ClassicHandler {
  const limiter = new RateLimiter((options.limits ?? DEFAULT_LIMITS).reads, WINDOW_MS, options.clock);

  return async (request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    if (!url.pathname.startsWith("/classic/")) {
      return false;
    }
    applyCors(request, response, options.webOrigins, options.dev);
    if (request.method === "OPTIONS") {
      response.writeHead(204);
      response.end();
      return true;
    }
    const read = request.method === "GET" ? readOf(request, url, options) : undefined;
    if (read === undefined) {
      writeJson(response, NOT_FOUND.status, NOT_FOUND.body);
      return true;
    }
    if (!limiter.check(clientIp(request, options.trustProxy))) {
      writeJson(response, 429, { error: "rate_limited" });
      return true;
    }
    await answer(response, read);
    return true;
  };
}

async function answer(response: ServerResponse, read: () => Promise<Answer>): Promise<void> {
  try {
    const { status, body } = await read();
    writeJson(response, status, body);
  } catch (error) {
    // Never the error itself: a database error quotes the row it failed on.
    console.error(`[classic] route failed: ${failureKind(error)}`);
    writeJson(response, 500, { error: "internal_error" });
  }
}

/** The read a path asks for, or `undefined` if it is not a route. */
function readOf(request: IncomingMessage, url: URL, options: ClassicRoutesOptions): (() => Promise<Answer>) | undefined {
  switch (url.pathname) {
    case LEADERBOARD:
      return () => leaderboard(url.searchParams, options.standings);
    case OWN_STATS:
      return () => ownStats(bearerToken(request), url.searchParams, options);
    default:
      return undefined;
  }
}

/** The game asked for; `undefined` if there is no such game. */
function rulesOf(query: URLSearchParams): Rules | undefined {
  return rulesSchema.safeParse(query.get("rules") ?? "classic").data;
}

async function leaderboard(query: URLSearchParams, standings: ClassicStandings): Promise<Answer> {
  const raw = query.get("limit");
  const limit = raw === null ? { success: true as const, data: classic.CLASSIC_LEADERBOARD_MAX } : limitParam.safeParse(raw);
  const rules = rulesOf(query);
  return limit.success && rules !== undefined ? { status: 200, body: await standings.leaderboard(limit.data, rules) } : INVALID;
}

async function ownStats(token: string | undefined, query: URLSearchParams, { auth, standings }: ClassicRoutesOptions): Promise<Answer> {
  const user = token === undefined ? undefined : await auth.resolveToken(token);
  if (user === undefined) {
    return UNAUTHORIZED;
  }
  const rules = rulesOf(query);
  if (rules === undefined) {
    return INVALID;
  }
  const found = await standings.stats(user.id, rules);
  return found === undefined ? NOT_FOUND : { status: 200, body: found };
}
