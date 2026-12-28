import type { IncomingMessage, ServerResponse } from "node:http";

import { CREST_SIZES, type CrestSize } from "@domino-poker/shared";

import { failureKind } from "../cup/failureKind.js";
import { applyCors, clientIp, writeJson } from "../http/httpUtils.js";
import { RateLimiter } from "../http/rateLimiter.js";
import type { ApiHandler } from "../httpServer.js";
import type { Clock } from "../timers/TurnTimerScheduler.js";
import type { Crests } from "./crestImage.js";

/** `GET /teams/crest/<code>?s=<width>`, for everybody: a crest is seen wherever its team is. */
export interface CrestRoutesOptions {
  readonly crests: Pick<Crests, "find" | "draw">;
  /** The switch `teams`. */
  readonly isOn: () => boolean;
  readonly webOrigins: readonly string[];
  readonly clock: Clock;
  readonly dev: boolean;
  /** Whether a proxy says from which address somebody comes. Else all behind one are counted as one. */
  readonly trustProxy: boolean;
}

const PATH = "/teams/crest/";
const HOUR_MS = 60 * 60_000;
/** Of one address in an hour: crests that have to be drawn first. They are ready from the founding on, so only one that failed then is ever missing. */
const DRAWINGS = 20;

type Refusal = readonly [status: number, error: string];

function sizeOf(asked: readonly string[]): CrestSize | undefined {
  return CREST_SIZES.find((size) => asked.length === 1 && asked[0] === String(size));
}

async function pictureFor(request: IncomingMessage, { pathname, searchParams }: URL, options: CrestRoutesOptions, drawings: RateLimiter): Promise<Uint8Array | Refusal> {
  const { crests, isOn, trustProxy } = options;
  if (!isOn()) return [503, "switched_off"];
  const size = sizeOf(searchParams.getAll("s"));
  if (size === undefined) return [400, "invalid_input"];
  const code = pathname.slice(PATH.length);
  const found = await crests.find(code, size);
  if (found === undefined) return [404, "not_found"];
  if (found.bytes !== null) return found.bytes;
  if (!drawings.check(clientIp(request, trustProxy))) return [429, "rate_limited"];
  await crests.draw(code);
  return (await crests.find(code, size))?.bytes ?? [500, "internal_error"];
}

/** To stand before the handler of `/teams`, which knows no such path. */
export function createCrestHandler(options: CrestRoutesOptions): ApiHandler {
  const drawings = new RateLimiter(DRAWINGS, HOUR_MS, options.clock);
  return async (request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    if (request.method !== "GET" || !url.pathname.startsWith(PATH)) return false;
    applyCors(request, response, options.webOrigins, options.dev);
    try {
      send(response, await pictureFor(request, url, options, drawings));
    } catch (error) {
      console.error(`[teams] a crest could not be given: ${failureKind(error)}`);
      send(response, [500, "internal_error"]);
    }
    return true;
  };
}

function send(response: ServerResponse, answer: Uint8Array | Refusal): void {
  if (!(answer instanceof Uint8Array)) {
    const [status, error] = answer;
    writeJson(response, status, { error });
    return;
  }
  response.writeHead(200, {
    "content-type": "image/webp",
    "x-content-type-options": "nosniff",
    // The code is the design, so its picture is never another one.
    "cache-control": "public, max-age=31536000, immutable",
    "content-length": String(answer.length)
  });
  response.end(answer);
}
