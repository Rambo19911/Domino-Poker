import type { IncomingMessage, ServerResponse } from "node:http";

import { z } from "zod";

import { applyCors, clientIp, writeJson } from "./httpUtils.js";
import { readJsonBody } from "./readJsonBody.js";
import { RateLimiter } from "./rateLimiter.js";

/**
 * Klienta kļūdu ziņojumu maršruts (`POST /stats/client-error`). Pārlūks te paziņo par
 * kļūdu, kas notikusi spēlētāja ierīcē, lai par to uzzinātu no servera žurnāla, nevis
 * tikai no spēlētāja konsoles. Anonīms (kļūda var notikt pirms pieteikšanās), tāpēc:
 *   1) IP rate-limit (ziņojumus nevar izmantot žurnāla pārpludināšanai);
 *   2) mazs ķermenis un stingra zod validācija ar garuma robežām;
 *   3) ziņojums ir tikai teksts žurnālā — nekas no tā netiek izpildīts vai rādīts citiem.
 *
 * Ceļš ir zem `/stats`, jo produkcijas starpniekserveris jau pārsūta `/stats*` uz šo
 * serveri — jauns maršruts neprasa mainīt izvietojuma konfigurāciju.
 */

const CLIENT_ERROR_PATH = "/stats/client-error";
const MAX_MESSAGE = 500;
const MAX_STACK = 4000;
const MAX_PATH = 200;
const MAX_VERSION = 20;
const MAX_USER_AGENT = 200;
/** Pietiek garākajam derīgajam ziņojumam; lielāks ķermenis ir 413. */
const CLIENT_ERROR_BODY_BYTES = 8 * 1024;
/** Uz IP: 20 ziņojumi stundā. Klients pats sūta ne vairāk par dažiem vienā lapas ielādē. */
const CLIENT_ERROR_RATE_LIMIT = 20;
const CLIENT_ERROR_RATE_WINDOW_MS = 60 * 60 * 1000;

const reportSchema = z.object({
  /** Kur kļūda noķerta: globālais `error`, nenoķerts solījums vai React zīmēšanas kļūda. */
  kind: z.enum(["error", "unhandledrejection", "render"]),
  message: z.string().min(1).max(MAX_MESSAGE),
  stack: z.string().max(MAX_STACK).optional(),
  /** Lapas ceļš BEZ vaicājuma daļas (klients to nogriež — tajā var būt privāti dati). */
  path: z.string().max(MAX_PATH).optional(),
  version: z.string().max(MAX_VERSION).optional()
});

export type ClientErrorReport = z.infer<typeof reportSchema> & {
  readonly userAgent?: string;
  /** Servera laiks (ms), kad ziņojums saņemts. */
  readonly at: number;
};

export type ClientErrorHandler = (
  request: IncomingMessage,
  response: ServerResponse
) => Promise<boolean>;

export interface ClientErrorRoutesOptions {
  /** Kur ziņojums nonāk (produkcijā: viena JSON rinda servera žurnālā). */
  readonly report: (entry: ClientErrorReport) => void;
  readonly webOrigins: readonly string[];
  readonly clock: () => number;
  readonly dev: boolean;
  readonly trustProxy: boolean;
}

/** Noklusējuma izvade: viena rinda, JSON kodēta (jaunas rindas ziņojumā nevar viltot žurnāla ierakstus). */
export function logClientError(entry: ClientErrorReport): void {
  console.error(`[client-error] ${JSON.stringify(entry)}`);
}

export function createClientErrorHandler(options: ClientErrorRoutesOptions): ClientErrorHandler {
  const limiter = new RateLimiter(
    CLIENT_ERROR_RATE_LIMIT,
    CLIENT_ERROR_RATE_WINDOW_MS,
    options.clock
  );

  return async (request, response) => {
    const path = new URL(request.url ?? "/", "http://localhost").pathname;
    if (path !== CLIENT_ERROR_PATH) {
      return false;
    }
    applyCors(request, response, options.webOrigins, options.dev);

    if (request.method === "OPTIONS") {
      response.writeHead(204);
      response.end();
      return true;
    }
    if (request.method !== "POST") {
      writeJson(response, 405, { error: "method_not_allowed" });
      return true;
    }
    if (!limiter.check(clientIp(request, options.trustProxy))) {
      writeJson(response, 429, { error: "rate_limited" });
      return true;
    }

    const body = await readJsonBody(request, CLIENT_ERROR_BODY_BYTES);
    if (!body.ok) {
      writeJson(response, body.status, {
        error: body.status === 413 ? "too_large" : "invalid_input"
      });
      return true;
    }
    const parsed = reportSchema.safeParse(body.value);
    if (!parsed.success) {
      writeJson(response, 400, { error: "invalid_input" });
      return true;
    }

    const userAgent = request.headers["user-agent"]?.slice(0, MAX_USER_AGENT);
    options.report({
      ...parsed.data,
      ...(userAgent === undefined ? {} : { userAgent }),
      at: options.clock()
    });
    response.writeHead(204);
    response.end();
    return true;
  };
}
