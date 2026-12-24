import type { IncomingMessage, ServerResponse } from "node:http";

import { z } from "zod";

import type { AuthService } from "../auth/AuthService.js";
import { failureKind } from "../cup/failureKind.js";
import type { DailyRewardsService } from "../daily/DailyRewardsService.js";
import { parseRef } from "../daily/wheel.js";
import type { ApiHandler } from "../httpServer.js";
import { applyCors, bearerToken, writeJson } from "./httpUtils.js";
import { RateLimiter } from "./rateLimiter.js";
import { readJsonBody } from "./readJsonBody.js";

/**
 * `GET /daily/rewards` and `POST /daily/wheel/spin`, with an account only. What they answer is in
 * `DailyRewardsService.ts`. The daily tasks' handler answers 404 for every path under `/daily/`
 * that it does not know: this one has to be asked before it.
 */
const REWARDS = "/daily/rewards";
const SPIN = "/daily/wheel/spin";
const HOUR_MS = 60 * 60 * 1000;

const spinSchema = z.object({
  ref: z.string().transform((text, context) => {
    const ref = parseRef(text);
    if (ref === undefined) {
      context.addIssue({ code: "custom", message: "not a spin" });
      return z.NEVER;
    }
    return ref;
  })
});

interface Answer {
  readonly status: number;
  readonly body: unknown;
}

const refusal = (status: number, error: string): Answer => ({ status, body: { error } });

interface Route {
  readonly method: "GET" | "POST";
  /** By account. */
  readonly limiter: RateLimiter;
  readonly answer: (userId: string, request: IncomingMessage) => Promise<Answer>;
}

export interface DailyRewardsRoutesOptions {
  readonly auth: Pick<AuthService, "resolveToken">;
  readonly rewards: DailyRewardsService;
  readonly webOrigins: readonly string[];
  readonly clock: () => number;
  readonly dev: boolean;
}

export function createDailyRewardsHandler(options: DailyRewardsRoutesOptions): ApiHandler {
  const { rewards, clock, auth, webOrigins, dev } = options;
  const routes = new Map<string, Route>([
    [REWARDS, { method: "GET", limiter: new RateLimiter(120, HOUR_MS, clock), answer: async (userId) => ({ status: 200, body: await rewards.rewards(userId) }) }],
    [SPIN, { method: "POST", limiter: new RateLimiter(30, HOUR_MS, clock), answer: (userId, request) => spin(rewards, userId, request) }]
  ]);

  return async (request, response) => {
    const route = routes.get(new URL(request.url ?? "/", "http://localhost").pathname);
    if (route === undefined) {
      return false;
    }
    applyCors(request, response, webOrigins, dev);
    if (request.method === "OPTIONS") {
      response.writeHead(204);
      response.end();
    } else {
      await send(response, answerOf(request, route, auth));
    }
    return true;
  };
}

async function spin(rewards: DailyRewardsService, userId: string, request: IncomingMessage): Promise<Answer> {
  const body = await readJsonBody(request);
  if (!body.ok) {
    return refusal(body.status, body.status === 413 ? "too_large" : "invalid_input");
  }
  const parsed = spinSchema.safeParse(body.value);
  if (!parsed.success) {
    return refusal(400, "invalid_input");
  }
  const result = await rewards.spin(userId, parsed.data.ref);
  return result.ok ? { status: 200, body: result.answer } : { status: 409, body: { error: "no_spin", wheel: result.wheel } };
}

async function answerOf(request: IncomingMessage, route: Route, auth: DailyRewardsRoutesOptions["auth"]): Promise<Answer> {
  if (request.method !== route.method) {
    return refusal(404, "not_found");
  }
  const token = bearerToken(request);
  const user = token === undefined ? undefined : await auth.resolveToken(token);
  if (user === undefined) {
    return refusal(401, "unauthorized");
  }
  return route.limiter.check(user.id) ? route.answer(user.id, request) : refusal(429, "rate_limited");
}

async function send(response: ServerResponse, answer: Promise<Answer>): Promise<void> {
  const { status, body } = await answer.catch((error: unknown) => {
    // Never the error itself: a database error quotes the row it failed on, and this one holds a spin nobody was told of.
    console.error(`[rewards] route failed: ${failureKind(error)}`);
    return refusal(500, "internal_error");
  });
  writeJson(response, status, body);
}
