import type { IncomingMessage, ServerResponse } from "node:http";

import { GAME_LANGUAGES, update } from "@domino-poker/shared";
import { z } from "zod";

import type { AuthService } from "../auth/AuthService.js";
import { applyCors, bearerToken, clientIp, writeJson } from "../http/httpUtils.js";
import { RateLimiter } from "../http/rateLimiter.js";
import { readJsonBody } from "../http/readJsonBody.js";
import type { ApiHandler } from "../httpServer.js";
import type { ReleaseNotesStore } from "../storage/ReleaseNotesStore.js";
import type { ReleaseNotes } from "./ReleaseNotes.js";

/**
 *   GET  /update/releases?before=8.1&limit=20        the versions that have notes, without them; for everybody
 *   GET  /update/notes?lang=lv&version=8.1           the notes of one version; for everybody
 *   GET  /update/notes?lang=lv&before=8.1&limit=20   the notes page by page: the lobby's dot, and pages from before `/update/releases`
 *   GET  /update/seen                                 { version | null }; signed-in accounts
 *   POST /update/seen  { version }                    the same answer, with what is now kept
 *
 * The rest of `/update/*` is not this module's: it leaves those paths alone.
 */
const releasesQuerySchema = z.object({
  before: update.versionSchema.optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20)
});
const notesQuerySchema = releasesQuerySchema.extend({
  // A language the game does not have is read in English, and never paid for.
  lang: z.enum(GAME_LANGUAGES).catch("en"),
  version: update.versionSchema.optional()
});
const seenSchema = z.strictObject({ version: update.versionSchema });

const HOUR_MS = 60 * 60 * 1000;
/** A lobby asks for the notes once when it opens; whole families and schools share an address. */
const DEFAULT_LIMITS = { notes: 1_200, seen: 240 } as const;

export interface ReleaseNotesRoutesOptions {
  readonly notes: Pick<ReleaseNotes, "list" | "page" | "isApplied">;
  readonly store: Pick<ReleaseNotesStore, "getLastSeenRelease" | "raiseLastSeenRelease">;
  readonly auth: Pick<AuthService, "resolveToken">;
  readonly webOrigins: readonly string[];
  readonly clock: () => number;
  readonly dev: boolean;
  readonly trustProxy: boolean;
  /** Requests an hour: notes, and the list of them, for each address, seen for each account. */
  readonly limits?: { readonly notes: number; readonly seen: number };
}

type Answer = readonly [status: number, body: unknown];
type Route = (request: IncomingMessage, url: URL) => Promise<Answer>;

const NOT_FOUND: Answer = [404, { error: "not_found" }];
const RATE_LIMITED: Answer = [429, { error: "rate_limited" }];
const INVALID_INPUT: Answer = [400, { error: "invalid_input" }];

export function createReleaseNotesHandler(options: ReleaseNotesRoutesOptions): ApiHandler {
  const paths = routesOf(options);
  return async (request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    const methods = paths[url.pathname];
    if (methods === undefined) {
      return false;
    }
    applyCors(request, response, options.webOrigins, options.dev);
    if (request.method === "OPTIONS") {
      response.writeHead(204);
      response.end();
      return true;
    }
    await answer(response, () => methods[request.method ?? ""]?.(request, url) ?? Promise.resolve(NOT_FOUND));
    return true;
  };
}

async function answer(response: ServerResponse, route: () => Promise<Answer>): Promise<void> {
  try {
    writeJson(response, ...(await route()));
  } catch (error) {
    console.error("[release-notes] route failed:", error);
    writeJson(response, 500, { error: "internal_error" });
  }
}

function routesOf(options: ReleaseNotesRoutesOptions): Partial<Record<string, Partial<Record<string, Route>>>> {
  const limits = options.limits ?? DEFAULT_LIMITS;
  const notesLimiter = new RateLimiter(limits.notes, HOUR_MS, options.clock);
  const seenLimiter = new RateLimiter(limits.seen, HOUR_MS, options.clock);
  return {
    "/update/releases": { GET: publicRoute(options.trustProxy, notesLimiter, releasesQuerySchema, (query) => options.notes.list(query)) },
    "/update/notes": { GET: publicRoute(options.trustProxy, notesLimiter, notesQuerySchema, (query) => options.notes.page(query)) },
    "/update/seen": {
      GET: accountRoute(options.auth, seenLimiter, (userId) => seenBy(options.store, userId)),
      POST: accountRoute(options.auth, seenLimiter, (userId, request) => markSeen(options, userId, request))
    }
  };
}

/** A route for everybody, as often as the address may ask. */
function publicRoute<Query>(trustProxy: boolean, limiter: RateLimiter, schema: z.ZodType<Query>, read: (query: Query) => Promise<unknown>): Route {
  return async (request, url) => {
    if (!limiter.check(clientIp(request, trustProxy))) {
      return RATE_LIMITED;
    }
    const query = schema.safeParse(Object.fromEntries(url.searchParams));
    return query.success ? [200, await read(query.data)] : INVALID_INPUT;
  };
}

/** A route of the account whose token the request carries. */
function accountRoute(
  auth: ReleaseNotesRoutesOptions["auth"],
  limiter: RateLimiter,
  route: (userId: string, request: IncomingMessage) => Promise<Answer>
): Route {
  return async (request) => {
    const token = bearerToken(request);
    const user = token === undefined ? undefined : await auth.resolveToken(token);
    if (user === undefined) {
      return [401, { error: "unauthorized" }];
    }
    return limiter.check(user.id) ? route(user.id, request) : RATE_LIMITED;
  };
}

async function seenBy(store: ReleaseNotesRoutesOptions["store"], userId: string): Promise<Answer> {
  return [200, { version: await store.getLastSeenRelease(userId) }];
}

async function markSeen({ notes, store }: ReleaseNotesRoutesOptions, userId: string, request: IncomingMessage): Promise<Answer> {
  const body = await readJsonBody(request);
  // A body that is too large has already closed the connection: nobody reads an answer of its own.
  const parsed = seenSchema.safeParse(body.ok ? body.value : undefined);
  if (!parsed.success) {
    return INVALID_INPUT;
  }
  if (!(await notes.isApplied(parsed.data.version))) {
    return [404, { error: "unknown_version" }];
  }
  await store.raiseLastSeenRelease(userId, parsed.data.version);
  return seenBy(store, userId);
}
