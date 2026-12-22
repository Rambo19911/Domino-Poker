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
 *   GET  /update/notes?lang=lv&before=8.1&limit=20   the release notes; for everybody
 *   GET  /update/seen                                 { version | null }; signed-in accounts
 *   POST /update/seen  { version }                    the same answer, with what is now kept
 *
 * The rest of `/update/*` is not this module's: it leaves those paths alone.
 */
const notesQuerySchema = z.object({
  // A language the game does not have is read in English, and never paid for.
  lang: z.enum(GAME_LANGUAGES).catch("en"),
  before: update.versionSchema.optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20)
});
const seenSchema = z.strictObject({ version: update.versionSchema });

const HOUR_MS = 60 * 60 * 1000;
/** A lobby asks for the notes once when it opens; whole families and schools share an address. */
const DEFAULT_LIMITS = { notes: 1_200, seen: 240 } as const;

export interface ReleaseNotesRoutesOptions {
  readonly notes: Pick<ReleaseNotes, "page" | "isApplied">;
  readonly store: Pick<ReleaseNotesStore, "getLastSeenRelease" | "raiseLastSeenRelease">;
  readonly auth: Pick<AuthService, "resolveToken">;
  readonly webOrigins: readonly string[];
  readonly clock: () => number;
  readonly dev: boolean;
  readonly trustProxy: boolean;
  /** Requests an hour: notes for each address, seen for each account. */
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
  const { notes, store, auth, clock } = options;
  const limits = options.limits ?? DEFAULT_LIMITS;
  const notesLimiter = new RateLimiter(limits.notes, HOUR_MS, clock);
  const seenLimiter = new RateLimiter(limits.seen, HOUR_MS, clock);

  const readNotes: Route = async (request, url) => {
    if (!notesLimiter.check(clientIp(request, options.trustProxy))) {
      return RATE_LIMITED;
    }
    const query = notesQuerySchema.safeParse(Object.fromEntries(url.searchParams));
    return query.success ? [200, await notes.page(query.data)] : INVALID_INPUT;
  };

  /** A route of the account whose token the request carries. */
  const forAccount =
    (route: (userId: string, request: IncomingMessage) => Promise<Answer>): Route =>
    async (request) => {
      const token = bearerToken(request);
      const user = token === undefined ? undefined : await auth.resolveToken(token);
      if (user === undefined) {
        return [401, { error: "unauthorized" }];
      }
      return seenLimiter.check(user.id) ? route(user.id, request) : RATE_LIMITED;
    };

  const readSeen = async (userId: string): Promise<Answer> => [200, { version: await store.getLastSeenRelease(userId) }];

  const writeSeen = async (userId: string, request: IncomingMessage): Promise<Answer> => {
    const body = await readJsonBody(request);
    if (!body.ok) {
      return body.status === 413 ? [413, { error: "too_large" }] : INVALID_INPUT;
    }
    const parsed = seenSchema.safeParse(body.value);
    if (!parsed.success) {
      return INVALID_INPUT;
    }
    if (!(await notes.isApplied(parsed.data.version))) {
      return [404, { error: "unknown_version" }];
    }
    await store.raiseLastSeenRelease(userId, parsed.data.version);
    return readSeen(userId);
  };

  return {
    "/update/notes": { GET: readNotes },
    "/update/seen": { GET: forAccount(readSeen), POST: forAccount(writeSeen) }
  };
}
