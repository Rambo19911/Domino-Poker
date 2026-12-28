import type { IncomingMessage } from "node:http";

import {
  friendAnswerSchema,
  friendCallSchema,
  friendClaimSchema,
  friendCommandSchema,
  publicAvatarKey,
  type FriendDeedDone,
  type FriendRefusal,
  type PublicKey
} from "@domino-poker/shared";
import type { z } from "zod";

import type { AuthService } from "../auth/AuthService.js";
import { failureKind } from "../cup/failureKind.js";
import { applyCors, bearerToken, clientIp, writeJson } from "../http/httpUtils.js";
import { RateLimiter } from "../http/rateLimiter.js";
import { readJsonBody } from "../http/readJsonBody.js";
import type { ApiHandler } from "../httpServer.js";
import type { FriendPerson } from "../storage/FriendStore.js";
import type { Clock } from "../timers/TurnTimerScheduler.js";
import { isDone, type FriendService } from "./FriendService.js";

/** `/friends`, as `@domino-poker/shared` describes it (`friends.ts`): its bodies, its answers and its refusals. */
export interface FriendRoutesOptions {
  readonly auth: Pick<AuthService, "resolveToken">;
  readonly service: FriendService;
  readonly webOrigins: readonly string[];
  readonly clock: Clock;
  readonly dev: boolean;
  readonly trustProxy: boolean;
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
/** Trying out names, links and people, each by itself, in a minute. */
const TRIES = 10;
/** In a minute: a table of friends is called with a press for each. How often each of them is disturbed `Calls` sees to. */
const CALLS = 60;
/** In an hour: what reaches somebody who has not asked for it, and what is dear to answer. */
const SELDOM = 60;
/** In an hour: reading, and answering or blocking those who ask. Whoever is asked by many must be able to do that with them all. */
const OFTEN = 1_200;

interface Reply {
  readonly status: number;
  readonly body: unknown;
}
const ok = (body: unknown): Reply => ({ status: 200, body });
const refused = (status: number, error: string): Reply => ({ status, body: { error } });

interface Route {
  /** Counted by the account; each of them has to agree. */
  readonly limits: readonly RateLimiter[];
  readonly run: (me: FriendPerson, request: IncomingMessage, query: URLSearchParams) => Promise<Reply>;
}

/** `run` with a body that `schema` accepts. */
function withBody<Body>(schema: z.ZodType<Body>, run: (me: FriendPerson, body: Body) => Promise<Reply>): Route["run"] {
  return async (me, request) => {
    const body = await readJsonBody(request);
    if (!body.ok) return refused(body.status, body.status === 413 ? "too_large" : "invalid_input");
    const parsed = schema.safeParse(body.value);
    return parsed.success ? run(me, parsed.data) : refused(400, "invalid_input");
  };
}

const replyTo = (outcome: FriendDeedDone | FriendRefusal): Reply => (isDone(outcome) ? ok({ answer: outcome }) : refused(409, outcome));

const LINK = "/friends/invite/";

export function createFriendHandler(options: FriendRoutesOptions): ApiHandler {
  const routes = routesOf(options.service, options.clock);
  const links = new RateLimiter(TRIES, MINUTE_MS, options.clock);

  return async (request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    if (url.pathname !== "/friends" && !url.pathname.startsWith("/friends/")) {
      return false;
    }
    applyCors(request, response, options.webOrigins, options.dev);
    if (request.method === "OPTIONS") {
      response.writeHead(204);
      response.end();
      return true;
    }
    try {
      const isLink = request.method === "GET" && url.pathname.startsWith(LINK);
      const { status, body } = await (isLink ? behindLink(request, url.pathname.slice(LINK.length), options, links) : forAccount(request, url, options, routes));
      writeJson(response, status, body);
    } catch (error) {
      // Never the error itself: a database error quotes the row, and the row has the accounts' ids.
      console.error(`[friends] route failed: ${failureKind(error)}`);
      if (!response.headersSent) {
        writeJson(response, 500, { error: "internal_error" });
      }
    }
    return true;
  };
}

/** What an account may ask, by method and path. */
function routesOf(service: FriendService, clock: Clock): ReadonlyMap<string, Route> {
  const [searches, asks] = [new RateLimiter(TRIES, MINUTE_MS, clock), new RateLimiter(TRIES, MINUTE_MS, clock)];
  const [reaching, counting, often] = [new RateLimiter(SELDOM, HOUR_MS, clock), new RateLimiter(SELDOM, HOUR_MS, clock), new RateLimiter(OFTEN, HOUR_MS, clock)];
  const toPlayer = (deed: (me: FriendPerson, player: PublicKey) => Promise<FriendDeedDone | FriendRefusal>): Route["run"] =>
    withBody(friendCommandSchema, async (me, { player }) => replyTo(await deed(me, player)));
  const calls = new RateLimiter(CALLS, MINUTE_MS, clock);
  const call = withBody(friendCallSchema, async (me, { player, room }) => {
    const answer = await service.call(me, player, room);
    if (answer === "called") return ok({ answer });
    return answer === "too_soon" ? refused(429, "rate_limited") : refused(409, answer);
  });
  const answer = withBody(friendAnswerSchema, async (me, { player, accept }) => replyTo(await service.answer(me, player, accept)));
  const claim = withBody(friendClaimSchema, async (me, { code }) => {
    const claimed = await service.claim(me, code);
    return typeof claimed === "string" ? refused(409, claimed) : ok(claimed);
  });

  return new Map<string, Route>([
    ["GET /friends", { limits: [often], run: async (me) => ok(await service.lists(me.userId)) }],
    ["GET /friends/invited", { limits: [counting], run: async (me) => ok(await service.invited(me.userId)) }],
    ["GET /friends/find", { limits: [searches], run: async (_me, _request, query) => ok(await service.find(query.get("name") ?? "")) }],
    ["POST /friends/ask", { limits: [asks, reaching], run: toPlayer((me, player) => service.ask(me, player)) }],
    ["POST /friends/remove", { limits: [reaching], run: toPlayer((me, player) => service.remove(me, player)) }],
    ["POST /friends/claim", { limits: [reaching], run: claim }],
    ["POST /friends/call", { limits: [calls], run: call }],
    ["POST /friends/answer", { limits: [often], run: answer }],
    ["POST /friends/block", { limits: [often], run: toPlayer((me, player) => service.block(me, player)) }],
    ["POST /friends/unblock", { limits: [often], run: toPlayer((me, player) => service.unblock(me, player)) }]
  ]);
}

/** Whose link it is, for guests too: they are counted by their address. */
async function behindLink(request: IncomingMessage, code: string, { service, trustProxy }: FriendRoutesOptions, links: RateLimiter): Promise<Reply> {
  if (!links.check(clientIp(request, trustProxy))) return refused(429, "rate_limited");
  return ok(await service.ownerOf(code));
}

async function forAccount(request: IncomingMessage, { pathname, searchParams }: URL, { auth }: FriendRoutesOptions, routes: ReadonlyMap<string, Route>): Promise<Reply> {
  const route = routes.get(`${request.method} ${pathname}`);
  if (route === undefined) return refused(404, "not_found");
  const token = bearerToken(request);
  const user = token === undefined ? undefined : await auth.resolveToken(token);
  if (user === undefined) return refused(401, "unauthorized");
  if (!route.limits.every((limiter) => limiter.check(user.id))) return refused(429, "rate_limited");
  const { id: userId, publicKey, username: name, avatar, avatarVersion } = user;
  return route.run({ userId, publicKey, name, avatar: publicAvatarKey(publicKey, avatar, avatarVersion) }, request, searchParams);
}
