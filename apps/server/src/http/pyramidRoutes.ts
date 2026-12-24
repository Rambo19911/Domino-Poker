import type { IncomingMessage } from "node:http";

import { pyramidFinishSchema } from "@domino-poker/shared";

import type { AuthService } from "../auth/AuthService.js";
import { failureKind } from "../cup/failureKind.js";
import type { ApiHandler } from "../httpServer.js";
import type { PyramidService } from "../pyramid/PyramidService.js";
import { applyCors, bearerToken, clientIp, writeJson } from "./httpUtils.js";
import { RateLimiter } from "./rateLimiter.js";
import { readJsonBody } from "./readJsonBody.js";

/**
 * `GET /daily/pyramid` and `POST /daily/pyramid/open` for anyone, `POST /daily/pyramid/finish` with
 * an account. What each takes and answers is in `pyramid.ts` of shared. Every other path under
 * `/daily/` is left to the daily tasks' handler, which answers 404 for these: this one has to be
 * asked before it.
 */
const PATH = "/daily/pyramid";
const HOUR_MS = 60 * 60 * 1000;

interface Answer {
  readonly status: number;
  readonly body: unknown;
}

const refusal = (status: number, error: string): Answer => ({ status, body: { error } });

interface Route {
  /** By account, a guest by address. */
  readonly limiter: RateLimiter;
  /** `userId`: nobody for a guest. */
  readonly answer: (userId: string | undefined, request: IncomingMessage) => Promise<Answer>;
}

export interface PyramidRoutesOptions {
  readonly auth: Pick<AuthService, "resolveToken">;
  readonly pyramid: PyramidService;
  readonly webOrigins: readonly string[];
  readonly clock: () => number;
  readonly dev: boolean;
  readonly trustProxy: boolean;
}

export function createPyramidHandler(options: PyramidRoutesOptions): ApiHandler {
  const routes = routesOf(options);

  return async (request, response) => {
    const path = new URL(request.url ?? "/", "http://localhost").pathname;
    if (path !== PATH && !path.startsWith(`${PATH}/`)) {
      return false;
    }
    applyCors(request, response, options.webOrigins, options.dev);
    if (request.method === "OPTIONS") {
      response.writeHead(204);
      response.end();
    } else {
      const { status, body } = await answerOf(request, routes.get(`${request.method} ${path}`), options).catch(failed);
      writeJson(response, status, body);
    }
    return true;
  };
}

function routesOf({ pyramid, clock }: PyramidRoutesOptions): ReadonlyMap<string, Route> {
  const limiter = (perHour: number): RateLimiter => new RateLimiter(perHour, HOUR_MS, clock);
  return new Map<string, Route>([
    [`GET ${PATH}`, { limiter: limiter(120), answer: async (userId) => ({ status: 200, body: await pyramid.day(userId) }) }],
    [`POST ${PATH}/open`, { limiter: limiter(60), answer: async (userId) => ({ status: 200, body: await pyramid.open(userId) }) }],
    [`POST ${PATH}/finish`, { limiter: limiter(60), answer: (userId, request) => finish(pyramid, userId, request) }]
  ]);
}

async function finish(pyramid: PyramidService, userId: string | undefined, request: IncomingMessage): Promise<Answer> {
  if (userId === undefined) {
    return refusal(401, "unauthorized");
  }
  const body = await readJsonBody(request);
  if (!body.ok) {
    return refusal(body.status, body.status === 413 ? "too_large" : "invalid_input");
  }
  const parsed = pyramidFinishSchema.safeParse(body.value);
  if (!parsed.success) {
    return refusal(400, "invalid_input");
  }
  const result = await pyramid.finish(userId, parsed.data);
  return result.ok ? { status: 200, body: result.answer } : refusal(409, result.refusal);
}

async function answerOf(request: IncomingMessage, route: Route | undefined, { auth, trustProxy }: PyramidRoutesOptions): Promise<Answer> {
  if (route === undefined) {
    return refusal(404, "not_found");
  }
  const token = bearerToken(request);
  const user = token === undefined ? undefined : await auth.resolveToken(token);
  if (!route.limiter.check(user?.id ?? clientIp(request, trustProxy))) {
    return refusal(429, "rate_limited");
  }
  return route.answer(user?.id, request);
}

function failed(error: unknown): Answer {
  // Never the error itself: a database error quotes the row it failed on, and this one holds the seed.
  console.error(`[pyramid] route failed: ${failureKind(error)}`);
  return refusal(500, "internal_error");
}
