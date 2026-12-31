import type { IncomingMessage, ServerResponse } from "node:http";

import { RECENT_REVIEWS, recentReviewsSchema, recentReviewsWithLeagueSchema } from "@domino-poker/shared";

import type { AuthService } from "../auth/AuthService.js";
import { applyCors, bearerToken, clientIp, writeJson } from "../http/httpUtils.js";
import { RateLimiter } from "../http/rateLimiter.js";
import type { ApiHandler } from "../httpServer.js";
import type { LeagueReviews } from "../league/LeagueReviews.js";
import type { ReviewService } from "./ReviewService.js";

/**
 * `GET /review/<match>`: a finished multiplayer game as the signed-in player lived it.
 * `GET /review/recent`: the latest of their finished games; with `?league=1` those of the weekly league too.
 * `GET /review/league/<day>`: their finished game of the league of that day, once the day is over.
 * (Behind a proxy `/review/*` must reach this server, or both are 404.)
 */
const PREFIX = "/review/";
const LEAGUE_GAME = /^league\/(\d{8})$/u;
const REQUESTS = 120;
const WINDOW_MS = 15 * 60 * 1000;

export interface ReviewRoutesOptions {
  readonly auth: Pick<AuthService, "resolveToken">;
  readonly reviews: Pick<ReviewService, "review" | "recent">;
  /** Missing where there is no league. */
  readonly league?: Pick<LeagueReviews, "review" | "recent"> | undefined;
  readonly webOrigins: readonly string[];
  readonly clock: () => number;
  readonly dev: boolean;
  readonly trustProxy: boolean;
}

export function createReviewHandler(options: ReviewRoutesOptions): ApiHandler {
  const limiter = new RateLimiter(REQUESTS, WINDOW_MS, options.clock);

  return async (request, response) => {
    const { pathname: path, searchParams } = new URL(request.url ?? "/", "http://localhost");
    if (!path.startsWith(PREFIX)) {
      return false;
    }
    applyCors(request, response, options.webOrigins, options.dev);
    if (request.method === "OPTIONS") {
      response.writeHead(204);
      response.end();
      return true;
    }
    if (request.method !== "GET") {
      writeJson(response, 404, { error: "not_found" });
      return true;
    }
    if (!limiter.check(clientIp(request, options.trustProxy))) {
      writeJson(response, 429, { error: "rate_limited" });
      return true;
    }
    try {
      await answer({ address: path.slice(PREFIX.length), asksLeague: searchParams.get("league") === "1" }, request, response, options);
    } catch (error) {
      console.error("[review] route error:", error);
      if (!response.headersSent) {
        writeJson(response, 500, { error: "internal_error" });
      }
    }
    return true;
  };
}

interface Asked {
  readonly address: string;
  /** Whether the page knows the games of the league. */
  readonly asksLeague: boolean;
}

async function answer(asked: Asked, request: IncomingMessage, response: ServerResponse, options: ReviewRoutesOptions): Promise<void> {
  const token = bearerToken(request);
  const user = token === undefined ? undefined : await options.auth.resolveToken(token);
  if (user === undefined) {
    writeJson(response, 401, { error: "unauthorized" });
    return;
  }
  const body = await (asked.address === "recent" ? recentOf(user.id, asked.asksLeague, options) : reviewAt(asked.address, user, options));
  // One and the same answer whatever the reason: nobody learns that a game they were not in exists.
  if (body === undefined) writeJson(response, 404, { error: "not_found" });
  else writeJson(response, 200, body);
}

async function recentOf(userId: string, asksLeague: boolean, { reviews, league }: ReviewRoutesOptions): Promise<object> {
  const games = await reviews.recent(userId);
  if (!asksLeague) return recentReviewsSchema.parse({ games });
  return recentReviewsWithLeagueSchema.parse({ games, league: await league?.recent(userId, RECENT_REVIEWS) });
}

async function reviewAt(address: string, { id, username }: { readonly id: string; readonly username: string }, { reviews, league }: ReviewRoutesOptions): Promise<object | undefined> {
  const day = LEAGUE_GAME.exec(address)?.[1];
  return day === undefined ? reviews.review(address, id) : league?.review(day, id, username);
}
