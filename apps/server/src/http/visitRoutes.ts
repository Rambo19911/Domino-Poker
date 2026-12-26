import type { IncomingMessage } from "node:http";

import { visitReportSchema, type VisitReport } from "@domino-poker/shared";

import type { CountryResolver } from "../admin/CountryResolver.js";
import type { ApiHandler } from "../httpServer.js";
import type { VisitStore } from "../storage/VisitStore.js";
import { visitCountOf } from "../visits/visitCount.js";
import { applyCors, clientIp, writeJson } from "./httpUtils.js";
import { RateLimiter } from "./rateLimiter.js";
import { readJsonBody } from "./readJsonBody.js";

/**
 * `POST /stats/visit`: a browser tells how far a visit came. Without an account, and nothing
 * of the sender is kept: the address gives a country, the browser a kind of device, and both
 * are forgotten. Under `/stats`, which the live site's proxy already hands to this server.
 */
const PATH = "/stats/visit";
const BODY_BYTES = 512;
/** Per address: a visit is a few reports, and people of one house or school share an address. */
const LIMIT = 120;
const HOUR_MS = 60 * 60 * 1000;

export interface VisitRoutesOptions {
  readonly store: Pick<VisitStore, "countVisit">;
  readonly countries: CountryResolver;
  readonly webOrigins: readonly string[];
  readonly clock: () => number;
  readonly dev: boolean;
  readonly trustProxy: boolean;
}

export function createVisitHandler(options: VisitRoutesOptions): ApiHandler {
  const limiter = new RateLimiter(LIMIT, HOUR_MS, options.clock);

  return async (request, response) => {
    if (new URL(request.url ?? "/", "http://localhost").pathname !== PATH) return false;
    applyCors(request, response, options.webOrigins, options.dev);
    const done = (): true => {
      response.writeHead(204);
      response.end();
      return true;
    };
    const refuse = (status: number, error: string): true => {
      writeJson(response, status, { error });
      return true;
    };

    if (request.method === "OPTIONS") return done();
    if (request.method !== "POST") return refuse(405, "method_not_allowed");
    const ip = clientIp(request, options.trustProxy);
    if (!limiter.check(ip)) return refuse(429, "rate_limited");
    const report = await readReport(request);
    if (report === null) return refuse(400, "invalid_input");

    const sender = { ip, userAgent: request.headers["user-agent"], acceptLanguage: request.headers["accept-language"] };
    const count = visitCountOf(report, sender, options.countries, options.clock());
    if (count !== null) await options.store.countVisit(count);
    return done();
  };
}

/** `null`: no report. Who sends more than `BODY_BYTES` hears nothing: `readJsonBody` cuts the connection. */
async function readReport(request: IncomingMessage): Promise<VisitReport | null> {
  const body = await readJsonBody(request, BODY_BYTES);
  const report = visitReportSchema.safeParse(body.ok ? body.value : null);
  return report.success ? report.data : null;
}
