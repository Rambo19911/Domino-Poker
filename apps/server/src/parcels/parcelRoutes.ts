import { openParcelSchema } from "@domino-poker/shared";

import type { AuthService } from "../auth/AuthService.js";
import { accountRoutes, ok, posted, refused, type AccountRoutes } from "../http/accountFrame.js";
import { RateLimiter } from "../http/rateLimiter.js";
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

function routesOf({ service, clock }: ParcelRoutesOptions): AccountRoutes {
  const limiter = new RateLimiter(REQUESTS_PER_HOUR, HOUR_MS, clock);
  return new Map([
    ["GET /parcels", { limits: [limiter], run: async ({ id }) => ok(await service.waiting(id)) }],
    [
      "POST /parcels/open",
      posted(limiter, openParcelSchema, async (me, { ref }) => {
        const opened = await service.open(me, ref);
        return typeof opened === "string" ? refused(409, opened) : ok(opened);
      })
    ]
  ]);
}

export const createParcelHandler = (options: ParcelRoutesOptions): ApiHandler => accountRoutes({ ...options, name: "parcels", owns: /^\/parcels(\/|$)/u }, routesOf(options));
