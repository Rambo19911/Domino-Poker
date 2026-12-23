import type { IncomingMessage, ServerResponse } from "node:http";

import { recentReviewsSchema } from "@domino-poker/shared";

import type { AuthService } from "../auth/AuthService.js";
import { applyCors, bearerToken, clientIp, writeJson } from "../http/httpUtils.js";
import { RateLimiter } from "../http/rateLimiter.js";
import type { ApiHandler } from "../httpServer.js";
import type { ReviewService } from "./ReviewService.js";

/**
 * `GET /review/<match>`: a finished multiplayer game as the signed-in player lived it.
 * `GET /review/recent`: the latest of their finished games.
 * (Behind a proxy `/review/*` must reach this server, or both are 404.)
 */
const PREFIX = "/review/";
const REQUESTS = 120;
const WINDOW_MS = 15 * 60 * 1000;

export interface ReviewRoutesOptions {
  readonly auth: Pick<AuthService, "resolveToken">;
  readonly reviews: Pick<ReviewService, "review" | "recent">;
  readonly webOrigins: readonly string[];
  readonly clock: () => number;
  readonly dev: boolean;
  readonly trustProxy: boolean;
}

export function createReviewHandler(options: ReviewRoutesOptions): ApiHandler {
  const limiter = new RateLimiter(REQUESTS, WINDOW_MS, options.clock);

  return async (request, response) => {
    const path = new URL(request.url ?? "/", "http://localhost").pathname;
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
      await answer(path.slice(PREFIX.length), request, response, options);
    } catch (error) {
      console.error("[review] route error:", error);
      if (!response.headersSent) {
        writeJson(response, 500, { error: "internal_error" });
      }
    }
    return true;
  };
}

async function answer(address: string, request: IncomingMessage, response: ServerResponse, { auth, reviews }: ReviewRoutesOptions): Promise<void> {
  const token = bearerToken(request);
  const userId = token === undefined ? undefined : (await auth.resolveToken(token))?.id;
  if (userId === undefined) {
    writeJson(response, 401, { error: "unauthorized" });
    return;
  }
  if (address === "recent") {
    writeJson(response, 200, recentReviewsSchema.parse({ games: await reviews.recent(userId) }));
    return;
  }
  // One and the same answer whatever the reason: nobody learns that a game they were not in exists.
  const review = await reviews.review(address, userId);
  if (review === undefined) writeJson(response, 404, { error: "not_found" });
  else writeJson(response, 200, review);
}
