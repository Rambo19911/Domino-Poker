import type { IncomingMessage, ServerResponse } from "node:http";

import { classic, maxIdentifierLength } from "@domino-poker/shared";
import { z } from "zod";

import { failureKind } from "../cup/failureKind.js";
import { applyCors, clientIp, writeJson } from "../http/httpUtils.js";
import { RateLimiter } from "../http/rateLimiter.js";
import type { Clock } from "../timers/TurnTimerScheduler.js";
import type { ClassicStandings } from "./classicStandings.js";

/**
 * Classic Domino's HTTP reads (design 02, `classicRoutes.ts`). Mounted only
 * with `CLASSIC_MODE=on`; with it off every `/classic/` path is 404.
 *
 *   GET /classic/leaderboard?limit=N   the leaderboard (J21), N in 1..100, 100 without it
 *   GET /classic/stats/:userId         an account's Classic statistics
 *
 * Both are public, need no token and are never cached (`no-store`), so a
 * match that just ended shows at once. Errors are codes in the style of the
 * other routes: `invalid_input` (400), `not_found` (404, also an account that
 * does not exist), `rate_limited` (429), `internal_error` (500). The bodies
 * are `classic.classicLeaderboardSchema` and `classic.classicStatsSchema`.
 */

export type ClassicHandler = (request: IncomingMessage, response: ServerResponse) => Promise<boolean>;

export interface ClassicRoutesOptions {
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
const STATS = /^\/classic\/stats\/([^/]+)$/u;

const limitParam = z
  .string()
  .regex(/^\d+$/u)
  .transform(Number)
  .pipe(z.number().int().min(1).max(classic.CLASSIC_LEADERBOARD_MAX));
const userIdParam = z.string().max(maxIdentifierLength);

type Answer = { readonly status: number; readonly body: unknown };

const INVALID: Answer = { status: 400, body: { error: "invalid_input" } };
const NOT_FOUND: Answer = { status: 404, body: { error: "not_found" } };

export function createClassicHandler(options: ClassicRoutesOptions): ClassicHandler {
  const limiter = new RateLimiter((options.limits ?? DEFAULT_LIMITS).reads, WINDOW_MS, options.clock);
  const { standings } = options;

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
    const read = request.method === "GET" ? readOf(url, standings) : undefined;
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
function readOf(url: URL, standings: ClassicStandings): (() => Promise<Answer>) | undefined {
  if (url.pathname === LEADERBOARD) {
    return () => leaderboard(url.searchParams.get("limit"), standings);
  }
  const id = STATS.exec(url.pathname)?.[1];
  return id === undefined ? undefined : () => stats(id, standings);
}

async function leaderboard(raw: string | null, standings: ClassicStandings): Promise<Answer> {
  const limit = raw === null ? { success: true as const, data: classic.CLASSIC_LEADERBOARD_MAX } : limitParam.safeParse(raw);
  return limit.success ? { status: 200, body: await standings.leaderboard(limit.data) } : INVALID;
}

async function stats(encoded: string, standings: ClassicStandings): Promise<Answer> {
  const userId = userIdParam.safeParse(decoded(encoded));
  if (!userId.success) {
    return INVALID;
  }
  const found = await standings.stats(userId.data);
  return found === undefined ? NOT_FOUND : { status: 200, body: found };
}

/** The path segment as the client encoded it; `undefined` if it is not valid percent-encoding. */
function decoded(segment: string): string | undefined {
  try {
    return decodeURIComponent(segment);
  } catch {
    return undefined;
  }
}
