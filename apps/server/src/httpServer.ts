import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import process from "node:process";

/**
 * One HTTP module's routes. Answers the request and resolves `true` when the path is its own;
 * resolves `false`, without touching the response, when it is not.
 */
export type ApiHandler = (request: IncomingMessage, response: ServerResponse) => Promise<boolean>;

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
   * The API modules, tried in this order; the first that claims the request answers it, and
   * a request none claims gets 404. `index.ts` builds the list. Without it every API path is 404.
   */
  readonly apiHandlers?: readonly ApiHandler[];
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

  void routeApiHandlers(request, response, options.apiHandlers ?? []);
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

/** Tries the API handlers in order; the first that returns `true` ends the search. */
async function routeApiHandlers(
  request: IncomingMessage,
  response: ServerResponse,
  handlers: readonly ApiHandler[]
): Promise<void> {
  try {
    for (const handler of handlers) {
      if (await handler(request, response)) {
        return;
      }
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
