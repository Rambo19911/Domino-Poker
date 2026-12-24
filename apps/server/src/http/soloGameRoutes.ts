import type { IncomingMessage, ServerResponse } from "node:http";

import { finishSoloGameSchema, startSoloGameSchema, type SoloGameRefusal } from "@domino-poker/shared";
import type { z } from "zod";

import type { AuthService } from "../auth/AuthService.js";
import { failureKind } from "../cup/failureKind.js";
import type { ApiHandler } from "../httpServer.js";
import type { SoloGameService } from "../solo/SoloGameService.js";
import { applyCors, bearerToken, writeJson } from "./httpUtils.js";
import { RateLimiter } from "./rateLimiter.js";
import { readJsonBody } from "./readJsonBody.js";

/**
 * `POST /classic/solo/{start,finish}`: a match against bots, with an account only. What each takes
 * and answers is in `soloGames.ts` of shared. Every other path under `/classic/` is left to
 * Classic's own handler, which answers 404 for these: this one has to be asked before it.
 */
const PATH = "/classic/solo/";
const HOUR_MS = 60 * 60 * 1000;

const REFUSAL_STATUS: Readonly<Record<SoloGameRefusal, number>> = {
  not_found: 404,
  wrong_record: 409,
  too_soon: 409
};

interface Answer {
  readonly status: number;
  readonly body: unknown;
}

const refusal = (status: number, error: string): Answer => ({ status, body: { error } });

interface Route {
  /** By account. */
  readonly limiter: RateLimiter;
  readonly answer: (userId: string, body: unknown) => Promise<Answer>;
}

export interface SoloGameRoutesOptions {
  readonly auth: Pick<AuthService, "resolveToken">;
  readonly games: SoloGameService;
  readonly webOrigins: readonly string[];
  readonly clock: () => number;
  readonly dev: boolean;
  /** Matches of All Fives may be started (`CLASSIC_FIVES`); without it, Classic's alone. */
  readonly fives?: boolean;
}

export function createSoloGameHandler(options: SoloGameRoutesOptions): ApiHandler {
  const routes = routesOf(options);

  return async (request, response) => {
    const path = new URL(request.url ?? "/", "http://localhost").pathname;
    if (!path.startsWith(PATH)) {
      return false;
    }
    applyCors(request, response, options.webOrigins, options.dev);
    if (request.method === "OPTIONS") {
      response.writeHead(204);
      response.end();
    } else {
      await respond(response, () => answerOf(request, routes.get(`${request.method} ${path}`), options.auth));
    }
    return true;
  };
}

function routesOf({ games, clock, fives = false }: SoloGameRoutesOptions): ReadonlyMap<string, Route> {
  return new Map([
    [
      `POST ${PATH}start`,
      {
        limiter: new RateLimiter(20, HOUR_MS, clock),
        answer: reading(startSoloGameSchema, async (userId, setup) =>
          setup.rules === "fives" && !fives ? refusal(400, "invalid_input") : { status: 200, body: await games.start({ userId, ...setup }) }
        )
      }
    ],
    [
      `POST ${PATH}finish`,
      {
        limiter: new RateLimiter(30, HOUR_MS, clock),
        answer: reading(finishSoloGameSchema, async (userId, record) => {
          const result = await games.finish({ userId, ...record });
          return result.ok ? { status: 200, body: result.answer } : refusal(REFUSAL_STATUS[result.refusal], result.refusal);
        })
      }
    ]
  ]);
}

/** `answer` with what `schema` reads of the body. */
function reading<Body>(schema: z.ZodType<Body>, answer: (userId: string, body: Body) => Promise<Answer>): Route["answer"] {
  return async (userId, body) => {
    const parsed = schema.safeParse(body);
    return parsed.success ? answer(userId, parsed.data) : refusal(400, "invalid_input");
  };
}

async function answerOf(request: IncomingMessage, route: Route | undefined, auth: SoloGameRoutesOptions["auth"]): Promise<Answer> {
  if (route === undefined) {
    return refusal(404, "not_found");
  }
  const token = bearerToken(request);
  const user = token === undefined ? undefined : await auth.resolveToken(token);
  if (user === undefined) {
    return refusal(401, "unauthorized");
  }
  if (!route.limiter.check(user.id)) {
    return refusal(429, "rate_limited");
  }
  const body = await readJsonBody(request);
  if (!body.ok) {
    return refusal(body.status, body.status === 413 ? "too_large" : "invalid_input");
  }
  return route.answer(user.id, body.value);
}

async function respond(response: ServerResponse, answer: () => Promise<Answer>): Promise<void> {
  try {
    const { status, body } = await answer();
    writeJson(response, status, body);
  } catch (error) {
    // Never the error itself: a database error quotes the row it failed on, and this one holds the seed.
    console.error(`[solo] route failed: ${failureKind(error)}`);
    writeJson(response, 500, { error: "internal_error" });
  }
}
