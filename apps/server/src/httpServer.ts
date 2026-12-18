import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import process from "node:process";

import type { AdminHandler } from "./admin/adminRoutes.js";
import type { ChatTranslateHandler } from "./chat/chatTranslateRoutes.js";
import type { CupHandler } from "./cup/cupRoutes.js";
import type { AuthHandler } from "./http/authRoutes.js";
import type { ClientErrorHandler } from "./http/clientErrorRoutes.js";
import type { ContactHandler } from "./http/contactRoutes.js";
import type { DailyTaskHandler } from "./http/dailyTaskRoutes.js";
import type { WeeklyTaskHandler } from "./http/weeklyTaskRoutes.js";
import type { SpRewardHandler } from "./http/spRewardRoutes.js";
import type { StatsHandler } from "./http/statsRoutes.js";
import type { SlotHandler } from "./http/slotRoutes.js";
import type { StoreHandler } from "./http/storeRoutes.js";

interface PoolCounts {
  readonly total: number;
  readonly idle: number;
  readonly waiting: number;
}

/** DB momentuzņēmums `/metrics` (strukturāli saderīgs ar `DbHealthReport` + event-bus pool). */
export interface DbHealthSnapshot {
  readonly ok: boolean;
  readonly latencyMs: number;
  readonly pool: PoolCounts;
  readonly fanout: { readonly rows: number; readonly oldestAgeMs: number };
  readonly tables: Record<string, { readonly rows: number; readonly bytes: number }>;
  /** Event-bus pool piesātinājums (ja PG fanout aktīvs); `undefined`, ja nav event bus. */
  readonly eventBusPool?: PoolCounts;
}

export interface HealthHttpServerOptions {
  /**
   * Aktīvo (handshake pabeigušo) savienojumu skaits `/metrics` atskaitei. Injicē
   * `index.ts` no gateway, lai httpServer paliek atsaistīts no tīkla slāņa.
   */
  readonly connectionCount?: () => number;
  /**
   * Opcionāla DB veselības zonde `/metrics` un `/health` (tikai PostgreSQL režīmā). Injicē
   * `index.ts` no `PostgresStorage.healthCheck`; SQLite režīmā netiek dota.
   */
  readonly dbHealth?: () => Promise<DbHealthSnapshot>;
  /** Cik ilgi `/health` gaida `dbHealth` (ms); noklusējums 2000. Testiem. */
  readonly healthTimeoutMs?: number;
  /**
   * Opcionāls auth HTTP maršrutu apstrādātājs (`/auth/*`). Injicē `index.ts` no
   * `createAuthHandler`. Atgriež `true`, ja apstrādāja ceļu, citādi `false` → 404.
   */
  readonly authHandler?: AuthHandler;
  /**
   * Opcionāls SP balvas maršrutu apstrādātājs (`/sp/*`, Fāze 2). Injicē `index.ts` no
   * `createSpRewardHandler`. Mēģināts PIRMS `authHandler`; atgriež `true`, ja apstrādāja.
   */
  readonly spRewardHandler?: SpRewardHandler;
  /**
   * Opcionāls padziļinātās statistikas maršruts (`GET /stats`, Fāze 5). Injicē
   * `index.ts` no `createStatsHandler`. Mēģināts PIRMS `authHandler`.
   */
  readonly statsHandler?: StatsHandler;
  /**
   * Opcionāls dienas uzdevumu maršruts (`/daily/*`). Injicē `index.ts`, ja ir maks + stats
   * + auth. Mēģināts PIRMS `authHandler`; atgriež `true`, ja apstrādāja ceļu.
   */
  readonly dailyHandler?: DailyTaskHandler;
  /**
   * Opcionāls nedēļas uzdevumu maršruts (`/weekly/*`). Injicē `index.ts`, ja ir maks + stats
   * + auth. Mēģināts PIRMS `authHandler`; atgriež `true`, ja apstrādāja ceļu.
   */
  readonly weeklyHandler?: WeeklyTaskHandler;
  /**
   * Opcionāls veikala maršruts (`/store/*`, Fāze 4 — tēmu pirkšana par monētām). Injicē
   * `index.ts` no `createStoreHandler`. Mēģināts API ķēdē; atgriež `true`, ja apstrādāja.
   */
  readonly storeHandler?: StoreHandler;
  /**
   * Opcionāls Domino Slots maršruts (`/slots/*`). Injicē `index.ts`, ja ir auth + maks ar
   * slotu spēju. Mēģināts API ķēdē PIRMS `authHandler`; atgriež `true`, ja apstrādāja ceļu.
   */
  readonly slotsHandler?: SlotHandler;
  /**
   * Weekly Cup routes (`/cup/*`). Injected by `index.ts` only with `CUP_MODE=on`;
   * without it the paths are unknown, like before the cup existed.
   */
  readonly cupHandler?: CupHandler;
  /**
   * Opcionāls kontaktformas maršruts (`POST /contact`). Injicē `index.ts`, ja serverim
   * ir e-pasta senderis. Mēģināts API ķēdē; atgriež `true`, ja apstrādāja ceļu.
   */
  readonly contactHandler?: ContactHandler;
  /** Klienta kļūdu ziņojumi (`POST /stats/client-error`); jāmēģina PIRMS `statsHandler`. */
  readonly clientErrorHandler?: ClientErrorHandler;
  /** Optional MP lobby chat translation HTTP route (`/chat/translate`). */
  readonly chatTranslateHandler?: ChatTranslateHandler;
  /**
   * Opcionāls admin paneļa maršruts (`/admin/*`). Injicē `index.ts`, ja admin iespējots
   * (parole + e-pasts + admin-store). Mēģināts API ķēdē PIRMS pārējiem; atgriež `true`,
   * ja apstrādāja ceļu.
   */
  readonly adminHandler?: AdminHandler;
}

/**
 * Mazs HTTP serviss operāciju vajadzībām: `/health` (dzīvīgums + datubāze) un `/metrics`
 * (Fāze 11 — servera RSS/CPU/uptime/savienojumi slodzes testam un VPS uzraudzībai).
 * Apzināti bez ārējām atkarībām; spēles loģika šeit neiekļūst.
 */
export function createHealthHttpServer(options: HealthHttpServerOptions = {}): Server {
  return createServer((request, response) => handleRequest(request, response, options));
}

function handleRequest(
  request: IncomingMessage,
  response: ServerResponse,
  options: HealthHttpServerOptions
): void {
  if (request.method === "GET" && request.url === "/health") {
    void answerHealth(response, options);
    return;
  }

  if (request.method === "GET" && request.url === "/metrics") {
    void collectMetrics(options)
      .then((metrics) => writeJson(response, 200, metrics))
      .catch((error: unknown) => {
        console.error("[metrics] failed to collect metrics:", error);
        writeJson(response, 500, { error: "metrics_failed" });
      });
    return;
  }

  if (options.chatTranslateHandler !== undefined) {
    void options
      .chatTranslateHandler(request, response)
      .then((handled) => {
        if (!handled) {
          routeAuthOr404(request, response, options);
        }
      })
      .catch((error: unknown) => {
        console.error("[chat-translate] handler failed:", error);
        if (!response.headersSent) {
          writeJson(response, 500, { error: "internal_error" });
        }
      });
    return;
  }

  routeAuthOr404(request, response, options);
}

/** Cik ilgi `/health` gaida datubāzi, pirms atbild 503 (zonde nedrīkst karāties). */
const DEFAULT_HEALTH_TIMEOUT_MS = 2000;

/**
 * `/health`: 200, ja process dzīvs UN datubāze atbild; 503, ja datubāze nav sasniedzama,
 * pārbaude met kļūdu vai nepabeidzas laikā. Bez `dbHealth` (SQLite: datubāze ir fails tajā
 * pašā procesā) paliek vienkāršs dzīvīguma signāls.
 */
async function answerHealth(
  response: ServerResponse,
  options: HealthHttpServerOptions
): Promise<void> {
  if (options.dbHealth === undefined) {
    writeJson(response, 200, { ok: true });
    return;
  }
  const db = await isDatabaseUp(
    options.dbHealth,
    options.healthTimeoutMs ?? DEFAULT_HEALTH_TIMEOUT_MS
  );
  writeJson(response, db ? 200 : 503, { ok: db, db });
}

async function isDatabaseUp(
  dbHealth: () => Promise<DbHealthSnapshot>,
  timeoutMs: number
): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const timedOut = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), timeoutMs);
  });
  try {
    return await Promise.race([dbHealth().then((report) => report.ok), timedOut]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function routeAuthOr404(
  request: IncomingMessage,
  response: ServerResponse,
  options: HealthHttpServerOptions
): void {
  void routeApiHandlers(request, response, options);
}

/** Mēģina API apstrādātājus secīgi (admin → contact → sp → stats → daily → weekly → store → auth); pirmais, kas atgriež `true`, beidz. */
async function routeApiHandlers(
  request: IncomingMessage,
  response: ServerResponse,
  options: HealthHttpServerOptions
): Promise<void> {
  try {
    if (options.adminHandler !== undefined && (await options.adminHandler(request, response))) {
      return;
    }
    if (options.contactHandler !== undefined && (await options.contactHandler(request, response))) {
      return;
    }
    if (options.spRewardHandler !== undefined && (await options.spRewardHandler(request, response))) {
      return;
    }
    if (
      options.clientErrorHandler !== undefined &&
      (await options.clientErrorHandler(request, response))
    ) {
      return;
    }
    if (options.statsHandler !== undefined && (await options.statsHandler(request, response))) {
      return;
    }
    if (options.dailyHandler !== undefined && (await options.dailyHandler(request, response))) {
      return;
    }
    if (options.weeklyHandler !== undefined && (await options.weeklyHandler(request, response))) {
      return;
    }
    if (options.storeHandler !== undefined && (await options.storeHandler(request, response))) {
      return;
    }
    if (options.slotsHandler !== undefined && (await options.slotsHandler(request, response))) {
      return;
    }
    if (options.cupHandler !== undefined && (await options.cupHandler(request, response))) {
      return;
    }
    if (options.authHandler !== undefined && (await options.authHandler(request, response))) {
      return;
    }
    writeJson(response, 404, { error: "Not found" });
  } catch (error: unknown) {
    console.error("[http] api handler failed:", error);
    if (!response.headersSent) {
      writeJson(response, 500, { error: "internal_error" });
    }
  }
}

/**
 * Servera procesa momentuzņēmums. CPU ir kumulatīvs (µs) — klients rēķina deltas.
 * PG režīmā pievieno `db` apakšobjektu ar veselību + pool piesātinājumu.
 */
async function collectMetrics(
  options: HealthHttpServerOptions
): Promise<Record<string, unknown>> {
  const memory = process.memoryUsage();
  const cpu = process.cpuUsage();
  const base = {
    uptimeSec: Math.round(process.uptime() * 1000) / 1000,
    rssBytes: memory.rss,
    heapUsedBytes: memory.heapUsed,
    cpuUserMicros: cpu.user,
    cpuSystemMicros: cpu.system,
    connections: options.connectionCount?.() ?? 0
  };
  if (options.dbHealth === undefined) {
    return base;
  }
  return { ...base, db: await options.dbHealth() };
}

function writeJson(response: ServerResponse, statusCode: number, body: unknown): void {
  response.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store"
  });
  response.end(JSON.stringify(body));
}
