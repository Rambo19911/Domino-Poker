import type { IncomingMessage, ServerResponse } from "node:http";

import { TREE_STEPS } from "@domino-poker/shared";
import { z } from "zod";

import type { AuthService } from "../auth/AuthService.js";
import { failureKind } from "../cup/failureKind.js";
import type { DailyRewardsService, WheelSpinResult } from "../daily/DailyRewardsService.js";
import type { TreeCollectResult, TreeGrowResult, TreeService } from "../daily/TreeService.js";
import { parseRef } from "../daily/wheel.js";
import type { ApiHandler } from "../httpServer.js";
import { applyCors, bearerToken, writeJson } from "./httpUtils.js";
import { RateLimiter } from "./rateLimiter.js";
import { readJsonBody } from "./readJsonBody.js";

/**
 * `GET /daily/rewards`, `POST /daily/wheel/spin`, `POST /daily/tree/collect` and `POST /daily/tree/grow`,
 * with an account only. What the first two answer is in `dailyWheel.ts` of shared, what the tree's
 * answer in its `dominoTree.ts`. The daily tasks' handler answers 404 for every path under `/daily/`
 * that it does not know: this one has to be asked before it.
 */
const REWARDS = "/daily/rewards";
const SPIN = "/daily/wheel/spin";
const COLLECT = "/daily/tree/collect";
const GROW = "/daily/tree/grow";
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

const growSchema = z.object({ step: z.int().min(1).max(TREE_STEPS.length) });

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
  readonly tree: TreeService;
  readonly webOrigins: readonly string[];
  readonly clock: () => number;
  readonly dev: boolean;
}

export function createDailyRewardsHandler(options: DailyRewardsRoutesOptions): ApiHandler {
  const { auth, webOrigins, dev } = options;
  const routes = routesOf(options);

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

function routesOf({ rewards, tree, clock }: DailyRewardsRoutesOptions): ReadonlyMap<string, Route> {
  const post = (answer: Route["answer"]): Route => ({ method: "POST", limiter: new RateLimiter(30, HOUR_MS, clock), answer });
  return new Map<string, Route>([
    [REWARDS, { method: "GET", limiter: new RateLimiter(120, HOUR_MS, clock), answer: async (userId) => ({ status: 200, body: await rewards.rewards(userId) }) }],
    [SPIN, post(withBody(spinSchema, async (userId, { ref }) => spun(await rewards.spin(userId, ref))))],
    [COLLECT, post(async (userId) => treeAnswer(await tree.collect(userId)))],
    [GROW, post(withBody(growSchema, async (userId, { step }) => treeAnswer(await tree.grow(userId, step))))]
  ]);
}

/** Answers only a request whose body is what the schema says. */
function withBody<Body>(schema: z.ZodType<Body>, answer: (userId: string, body: Body) => Promise<Answer>): Route["answer"] {
  return async (userId, request) => {
    const body = await readJsonBody(request);
    if (!body.ok) {
      return refusal(body.status, body.status === 413 ? "too_large" : "invalid_input");
    }
    const parsed = schema.safeParse(body.value);
    return parsed.success ? answer(userId, parsed.data) : refusal(400, "invalid_input");
  };
}

const spun = (result: WheelSpinResult): Answer =>
  result.ok ? { status: 200, body: result.answer } : { status: 409, body: { error: "no_spin", wheel: result.wheel } };

const treeAnswer = (result: TreeCollectResult | TreeGrowResult): Answer =>
  result.ok ? { status: 200, body: result.answer } : refusal(409, result.refusal);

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
