import type { IncomingMessage } from "node:http";

import { league, parsePublicKey } from "@domino-poker/shared";
import { z } from "zod";

import type { AuthService } from "../auth/AuthService.js";
import { failureKind } from "../cup/failureKind.js";
import { applyCors, bearerToken, writeJson } from "../http/httpUtils.js";
import { RateLimiter } from "../http/rateLimiter.js";
import { readJsonBody } from "../http/readJsonBody.js";
import type { ApiHandler } from "../httpServer.js";
import type { Clock } from "../timers/TurnTimerScheduler.js";
import type { LeaguePages } from "./LeaguePages.js";

/** `/league`, as `@domino-poker/shared` describes it (`league/answers.ts`): its bodies, its answers and its refusals. */
export interface LeagueRoutesOptions {
  readonly auth: Pick<AuthService, "resolveToken">;
  readonly pages: Pick<LeaguePages, "mine" | "group" | "player" | "rating" | "saw">;
  readonly webOrigins: readonly string[];
  readonly clock: Clock;
  readonly dev: boolean;
}

/** Of one account: a page asks with every visit to the lobby, after every game and for every card. */
const REQUESTS_PER_HOUR = 1_200;
const HOUR_MS = 60 * 60_000;
const PLAYER = "/league/player/";

interface Reply {
  readonly status: number;
  readonly body: unknown;
}
/** Only what the schema names goes out. */
const ok = <T>(schema: z.ZodType<T>, answer: T): Reply => ({ status: 200, body: schema.parse(answer) });
const refused = (status: number, error: string): Reply => ({ status, body: { error } });

type Route = (me: string, request: IncomingMessage) => Promise<Reply>;

function routeOf(method: string | undefined, { pathname: path, searchParams }: URL, pages: LeagueRoutesOptions["pages"]): Route | undefined {
  if (method === "GET" && path.startsWith(PLAYER)) return (me) => cardOf(me, path.slice(PLAYER.length), pages);
  switch (`${method} ${path}`) {
    case "GET /league/me":
      return async (me) => ok(league.myLeagueSchema, await pages.mine(me));
    case "GET /league/group":
      return async (me) => ok(league.leagueGroupSchema, await pages.group(me));
    case "GET /league/rating":
      return (me) => ratingAfter(me, searchParams.get("match"), pages);
    case "POST /league/seen":
      return (me, request) => saw(me, request, pages);
    default:
      return undefined;
  }
}

/** Every room has a UUID for its id, so what is none names no match, and the database is not asked. */
async function ratingAfter(me: string, text: string | null, pages: LeagueRoutesOptions["pages"]): Promise<Reply> {
  const match = z.uuid().safeParse(text);
  return match.success ? ok(league.gameRatingSchema, await pages.rating(me, match.data)) : refused(400, "invalid_input");
}

async function cardOf(me: string, text: string, pages: LeagueRoutesOptions["pages"]): Promise<Reply> {
  const key = parsePublicKey(text);
  const card = key === null ? undefined : await pages.player(me, key);
  return card === undefined ? refused(404, "not_found") : ok(league.leaguePlayerSchema, card);
}

async function saw(me: string, request: IncomingMessage, pages: LeagueRoutesOptions["pages"]): Promise<Reply> {
  const read = await readJsonBody(request);
  const body = league.sawWeekSchema.safeParse(read.ok ? read.value : undefined);
  if (!body.success) return refused(400, "invalid_input");
  await pages.saw(me, body.data.week);
  return ok(league.sawAnswerSchema, { read: true });
}

async function reply(route: Route | undefined, request: IncomingMessage, auth: LeagueRoutesOptions["auth"], limiter: RateLimiter): Promise<Reply> {
  if (route === undefined) return refused(404, "not_found");
  const token = bearerToken(request);
  const me = token === undefined ? undefined : (await auth.resolveToken(token))?.id;
  if (me === undefined) return refused(401, "unauthorized");
  return limiter.check(me) ? route(me, request) : refused(429, "rate_limited");
}

export function createLeagueHandler({ auth, pages, webOrigins, clock, dev }: LeagueRoutesOptions): ApiHandler {
  const limiter = new RateLimiter(REQUESTS_PER_HOUR, HOUR_MS, clock);

  return async (request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    if (!url.pathname.startsWith("/league/")) return false;
    applyCors(request, response, webOrigins, dev);
    if (request.method === "OPTIONS") {
      response.writeHead(204);
      response.end();
      return true;
    }
    try {
      const { status, body } = await reply(routeOf(request.method, url, pages), request, auth, limiter);
      writeJson(response, status, body);
    } catch (error) {
      // Never the error itself: a database error quotes the row, and the row has the accounts' ids.
      console.error(`[league] route failed: ${failureKind(error)}`);
      if (!response.headersSent) writeJson(response, 500, { error: "internal_error" });
    }
    return true;
  };
}
