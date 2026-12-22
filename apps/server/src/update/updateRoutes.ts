import type { IncomingMessage, ServerResponse } from "node:http";

import type { update } from "@domino-poker/shared";

import { applyCors, clientIp, writeJson } from "../http/httpUtils.js";
import { RateLimiter } from "../http/rateLimiter.js";
import type { Clock } from "../timers/TurnTimerScheduler.js";

/**
 * `GET /update/status` (07-contract.md): the version the server runs and what
 * players are told about an update. Public and answered from memory. Every other
 * path is somebody else's.
 */

export interface UpdateStatusRouteOptions {
  readonly status: () => update.UpdateStatus;
  readonly webOrigins: readonly string[];
  readonly clock: Clock;
  readonly dev: boolean;
  readonly trustProxy: boolean;
}

/** Every open page asks once a minute, and again when it is looked at: hundreds of people may share one address. */
const REQUESTS_PER_MINUTE = 600;

export function createUpdateStatusHandler(options: UpdateStatusRouteOptions) {
  const limiter = new RateLimiter(REQUESTS_PER_MINUTE, 60_000, options.clock);

  return async (request: IncomingMessage, response: ServerResponse): Promise<boolean> => {
    if (new URL(request.url ?? "/", "http://localhost").pathname !== "/update/status") {
      return false;
    }
    applyCors(request, response, options.webOrigins, options.dev);
    if (request.method === "OPTIONS") {
      response.writeHead(204);
      response.end();
    } else if (request.method !== "GET") {
      writeJson(response, 404, { error: "not_found" });
    } else if (!limiter.check(clientIp(request, options.trustProxy))) {
      writeJson(response, 429, { error: "rate_limited" });
    } else {
      writeJson(response, 200, options.status());
    }
    return true;
  };
}
