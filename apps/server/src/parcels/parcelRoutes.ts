import type { IncomingMessage } from "node:http";

import { openParcelSchema } from "@domino-poker/shared";

import type { AuthService } from "../auth/AuthService.js";
import { failureKind } from "../cup/failureKind.js";
import { applyCors, bearerToken, writeJson } from "../http/httpUtils.js";
import { RateLimiter } from "../http/rateLimiter.js";
import { readJsonBody } from "../http/readJsonBody.js";
import type { ApiHandler } from "../httpServer.js";
import type { Clock } from "../timers/TurnTimerScheduler.js";
import type { ParcelService } from "./ParcelService.js";

/** `/parcels`, as `@domino-poker/shared` describes it (`parcels.ts`): its bodies, its answers and its refusals. */
export interface ParcelRoutesOptions {
  readonly auth: Pick<AuthService, "resolveToken">;
  readonly service: Pick<ParcelService, "waiting" | "open">;
  readonly webOrigins: readonly string[];
  readonly clock: Clock;
  readonly dev: boolean;
}

/** Of one account: a page asks with every visit to the lobby and after every news. */
const REQUESTS_PER_HOUR = 1_200;
const HOUR_MS = 60 * 60_000;

interface Reply {
  readonly status: number;
  readonly body: unknown;
}
const refused = (status: number, error: string): Reply => ({ status, body: { error } });

type Route = (userId: string, request: IncomingMessage) => Promise<Reply>;

const routesOf = (service: ParcelRoutesOptions["service"]): Readonly<Record<string, Route>> => ({
  "GET /parcels": async (userId) => ({ status: 200, body: await service.waiting(userId) }),
  "POST /parcels/open": async (userId, request) => {
    const body = await readJsonBody(request);
    const parsed = openParcelSchema.safeParse(body.ok ? body.value : undefined);
    if (!parsed.success) return refused(400, "invalid_input");
    const opened = await service.open(userId, parsed.data.ref);
    return typeof opened === "string" ? refused(409, opened) : { status: 200, body: opened };
  }
});

async function reply(route: Route | undefined, request: IncomingMessage, auth: ParcelRoutesOptions["auth"], limiter: RateLimiter): Promise<Reply> {
  if (route === undefined) return refused(404, "not_found");
  const token = bearerToken(request);
  const user = token === undefined ? undefined : await auth.resolveToken(token);
  if (user === undefined) return refused(401, "unauthorized");
  return limiter.check(user.id) ? route(user.id, request) : refused(429, "rate_limited");
}

export function createParcelHandler({ auth, service, webOrigins, clock, dev }: ParcelRoutesOptions): ApiHandler {
  const routes = routesOf(service);
  const limiter = new RateLimiter(REQUESTS_PER_HOUR, HOUR_MS, clock);

  return async (request, response) => {
    const path = new URL(request.url ?? "/", "http://localhost").pathname;
    if (path !== "/parcels" && !path.startsWith("/parcels/")) return false;
    applyCors(request, response, webOrigins, dev);
    if (request.method === "OPTIONS") {
      response.writeHead(204);
      response.end();
      return true;
    }
    try {
      const { status, body } = await reply(routes[`${request.method} ${path}`], request, auth, limiter);
      writeJson(response, status, body);
    } catch (error) {
      // Never the error itself: a database error quotes the row, and the row has the accounts' ids.
      console.error(`[parcels] route failed: ${failureKind(error)}`);
      if (!response.headersSent) writeJson(response, 500, { error: "internal_error" });
    }
    return true;
  };
}
