import { isAllowedOrigin } from "../http/httpUtils.js";
import { createTokenBucket, takeToken } from "./tokenBucket.js";

/**
 * Cross-site WebSocket hijacking guard: which browser pages may open the game socket.
 *
 * The live web client is served from the same origin as `/ws` (Caddy splits by path), so
 * the HTTP CORS list `WEB_ORIGIN` is never exercised there and its value on the VPS cannot
 * be relied on. The public game origins below are therefore always allowed; `WEB_ORIGIN`
 * adds to them (Docker test environment, LAN address, local setups), and development
 * allows any loopback origin exactly as the HTTP CORS rule does (`isAllowedOrigin`).
 *
 * Keep in step with `SITE_URL` in apps/web/lib/site.ts (www redirects to it in Caddy).
 */
export const PUBLIC_GAME_ORIGINS: readonly string[] = [
  "https://domino-poker.com",
  "https://www.domino-poker.com"
];

/** Normalized allow-list, built once at start. */
export interface OriginAllowList {
  readonly origins: readonly string[];
  /** Development: any loopback origin (same rule as the HTTP CORS helper). */
  readonly dev: boolean;
}

/** Lowercase, no surrounding space, no trailing slash. */
function normalizeOrigin(value: string): string {
  return value.trim().toLowerCase().replace(/\/+$/u, "");
}

export function buildOriginAllowList(configured: readonly string[], dev: boolean): OriginAllowList {
  const origins = [...PUBLIC_GAME_ORIGINS, ...configured]
    .map(normalizeOrigin)
    .filter((origin) => origin !== "" && origin !== "null");
  return { origins: [...new Set(origins)], dev };
}

/**
 * A missing Origin is allowed: browsers always send one on a WebSocket, so only
 * non-browser clients omit it, and those cannot carry a victim's browser credentials.
 * A present Origin must match the list exactly (scheme + host + port).
 */
export function isUpgradeOriginAllowed(origin: string | undefined, list: OriginAllowList): boolean {
  if (origin === undefined) {
    return true;
  }
  return isAllowedOrigin(normalizeOrigin(origin), list.origins, list.dev);
}

const LOGGED_ORIGIN_MAX_CHARS = 100;
const LOG_BURST = 10;
const LOG_REFILL_MS = 6_000;

/**
 * One log line per refused upgrade, at most a burst of 10 and then one every 6 s, so a
 * script hammering the socket cannot flood the journal. The line carries the origin
 * only (cut to 100 characters): never the address, user or token.
 */
export function createRefusedOriginLog(
  write: (line: string) => void,
  clock: () => number
): (origin: string) => void {
  const bucket = createTokenBucket(LOG_BURST, clock());
  let skipped = 0;
  return (origin) => {
    if (!takeToken(bucket, clock(), LOG_BURST, LOG_REFILL_MS)) {
      skipped += 1;
      return;
    }
    const shown = JSON.stringify(origin.slice(0, LOGGED_ORIGIN_MAX_CHARS));
    const tail = skipped > 0 ? ` (${skipped} earlier refusals not logged)` : "";
    skipped = 0;
    write(`[gateway] refused WebSocket upgrade: origin ${shown} is not allowed${tail}`);
  };
}
