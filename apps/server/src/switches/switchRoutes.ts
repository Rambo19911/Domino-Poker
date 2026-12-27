import type { SwitchKey } from "@domino-poker/shared";

import { applyCors, clientIp, writeJson } from "../http/httpUtils.js";
import { RateLimiter } from "../http/rateLimiter.js";
import type { ApiHandler } from "../httpServer.js";
import type { Clock } from "../timers/TurnTimerScheduler.js";

export interface SwitchRoutesOptions {
  readonly off: () => readonly SwitchKey[];
  readonly webOrigins: readonly string[];
  readonly clock: Clock;
  readonly dev: boolean;
  readonly trustProxy: boolean;
}

/** A page asks once as it loads; hundreds of people may share one address. */
const REQUESTS_PER_MINUTE = 600;

/** `GET /switches`: `{ off }`, the parts of the game that are off now. For everybody, guests too, and from memory. */
export function createSwitchesHandler({ off, webOrigins, clock, dev, trustProxy }: SwitchRoutesOptions): ApiHandler {
  const limiter = new RateLimiter(REQUESTS_PER_MINUTE, 60_000, clock);

  return async (request, response) => {
    if (new URL(request.url ?? "/", "http://localhost").pathname !== "/switches") {
      return false;
    }
    applyCors(request, response, webOrigins, dev);
    if (request.method === "OPTIONS") {
      response.writeHead(204);
      response.end();
    } else if (request.method !== "GET") {
      writeJson(response, 404, { error: "not_found" });
    } else if (!limiter.check(clientIp(request, trustProxy))) {
      writeJson(response, 429, { error: "rate_limited" });
    } else {
      writeJson(response, 200, { off: off() });
    }
    return true;
  };
}
