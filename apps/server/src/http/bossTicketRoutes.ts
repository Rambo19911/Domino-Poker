import type { IncomingMessage, ServerResponse } from "node:http";

import { buyBossTicketSchema, finishBossTicketSchema, startBossTicketSchema, type BossTicketRefusal } from "@domino-poker/shared";
import type { z } from "zod";

import type { AuthService } from "../auth/AuthService.js";
import type { ApiHandler } from "../httpServer.js";
import type { BossTicketResult, BossTicketService } from "../sp/BossTicketService.js";
import type { WalletService } from "../wallet/WalletService.js";
import { applyCors, bearerToken, writeJson } from "./httpUtils.js";
import { RateLimiter } from "./rateLimiter.js";
import { readJsonBody } from "./readJsonBody.js";

/**
 * `GET /sp/boss-ticket` and `POST /sp/boss-ticket/{buy,start,finish}`: a boss game played for
 * points, with an account only. What each answers is in `bossTickets.ts` of shared.
 */
const PATH = "/sp/boss-ticket";
const HOUR_MS = 60 * 60 * 1000;

/** Whether the path is one of these routes; every other one under `/sp/` belongs to ordinary games. */
export function isBossTicketPath(path: string): boolean {
  return path === PATH || path.startsWith(`${PATH}/`);
}

const REFUSAL_STATUS: Readonly<Record<BossTicketRefusal, number>> = {
  insufficient_coins: 402,
  unknown_ticket: 404,
  ticket_open: 409,
  ticket_mismatch: 409,
  ticket_used_up: 409,
  ticket_not_started: 409,
  finished_too_soon: 409
};

export interface BossTicketRoutesOptions {
  readonly auth: Pick<AuthService, "resolveToken">;
  readonly tickets: BossTicketService;
  readonly wallet: Pick<WalletService, "getBalance">;
  readonly webOrigins: readonly string[];
  readonly clock: () => number;
  readonly dev: boolean;
}

export function createBossTicketHandler(options: BossTicketRoutesOptions): ApiHandler {
  const { auth, tickets, wallet, clock } = options;
  // By account. A purchase as often as one in the store, everything else as often as the store is read.
  const limiter = (times: number) => new RateLimiter(times, HOUR_MS, clock);
  const limits = { view: limiter(120), buy: limiter(200), start: limiter(120), finish: limiter(120) };

  /** Runs `answer` for a signed-in player who has not asked too often, with what `schema` reads of the body. */
  async function post<Body>(
    request: IncomingMessage,
    response: ServerResponse,
    limit: RateLimiter,
    schema: z.ZodType<Body>,
    answer: (userId: string, body: Body) => Promise<BossTicketResult<unknown, BossTicketRefusal>>
  ): Promise<void> {
    const userId = await admit(request, response, limit);
    if (userId === undefined) return;
    const body = await readJsonBody(request);
    if (!body.ok) {
      writeJson(response, body.status, { error: body.status === 413 ? "too_large" : "invalid_input" });
      return;
    }
    const parsed = schema.safeParse(body.value);
    if (!parsed.success) {
      writeJson(response, 400, { error: "invalid_input" });
      return;
    }
    const result = await answer(userId, parsed.data);
    if (result.ok) {
      writeJson(response, 200, result.answer);
      return;
    }
    const { refusal: error } = result;
    writeJson(response, REFUSAL_STATUS[error], error === "insufficient_coins" ? { error, balance: await wallet.getBalance(userId) } : { error });
  }

  /** The signed-in player's id, or `undefined` once the request has been refused. */
  async function admit(request: IncomingMessage, response: ServerResponse, limit: RateLimiter): Promise<string | undefined> {
    const token = bearerToken(request);
    const user = token ? await auth.resolveToken(token) : undefined;
    if (!user) {
      writeJson(response, 401, { error: "unauthorized" });
      return undefined;
    }
    if (!limit.check(user.id)) {
      writeJson(response, 429, { error: "rate_limited" });
      return undefined;
    }
    return user.id;
  }

  async function route(request: IncomingMessage, response: ServerResponse, path: string): Promise<void> {
    switch (`${request.method} ${path}`) {
      case `GET ${PATH}`: {
        const userId = await admit(request, response, limits.view);
        if (userId !== undefined) writeJson(response, 200, await tickets.view(userId));
        return;
      }
      case `POST ${PATH}/buy`:
        return post(request, response, limits.buy, buyBossTicketSchema, (userId, wanted) => tickets.buy(userId, wanted));
      case `POST ${PATH}/start`:
        return post(request, response, limits.start, startBossTicketSchema, (userId, { ticketId }) => tickets.start(userId, ticketId));
      case `POST ${PATH}/finish`:
        return post(request, response, limits.finish, finishBossTicketSchema, (userId, { ticketId, placement }) => tickets.finish(userId, ticketId, placement));
      default:
        writeJson(response, 404, { error: "not_found" });
    }
  }

  return async (request, response) => {
    const path = new URL(request.url ?? "/", "http://localhost").pathname;
    if (!isBossTicketPath(path)) {
      return false;
    }
    applyCors(request, response, options.webOrigins, options.dev);
    if (request.method === "OPTIONS") {
      response.writeHead(204);
      response.end();
      return true;
    }
    try {
      await route(request, response, path);
    } catch (error) {
      console.error("[boss-ticket] route error:", error);
      if (!response.headersSent) {
        writeJson(response, 500, { error: "internal_error" });
      }
    }
    return true;
  };
}
