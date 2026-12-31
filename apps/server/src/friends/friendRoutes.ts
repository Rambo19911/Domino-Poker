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

import type { AuthService, SelfUser } from "../auth/AuthService.js";
import { accepted, forAccount, framed, ok, refused, routeOf, type AccountRoute, type AccountRoutes, type Answer } from "../http/accountFrame.js";
import { clientIp } from "../http/httpUtils.js";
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

const personOf = ({ id: userId, publicKey, username: name, avatar, avatarVersion }: SelfUser): FriendPerson => ({ userId, publicKey, name, avatar: publicAvatarKey(publicKey, avatar, avatarVersion) });

/** `run` with a body that `schema` accepts. Here alone a body that is too large is called so. */
function withBody<Body>(schema: z.ZodType<Body>, run: (me: FriendPerson, body: Body) => Promise<Answer>): AccountRoute["run"] {
  return async (me, { request }) => {
    const read = await readJsonBody(request);
    if (!read.ok) return read.status === 413 ? refused(413, "too_large") : refused(400, "invalid_input");
    return accepted(schema, read.value, (body) => run(personOf(me), body));
  };
}

const replyTo = (outcome: FriendDeedDone | FriendRefusal): Answer => (isDone(outcome) ? ok({ answer: outcome }) : refused(409, outcome));

const LINK = "/friends/invite/";

export function createFriendHandler(options: FriendRoutesOptions): ApiHandler {
  const routes = routesOf(options.service, options.clock);
  const links = new RateLimiter(TRIES, MINUTE_MS, options.clock);
  return framed({ ...options, name: "friends", owns: /^\/friends(\/|$)/u }, (asked) => {
    const { request, url } = asked;
    const isLink = request.method === "GET" && url.pathname.startsWith(LINK);
    return isLink ? behindLink(request, url.pathname.slice(LINK.length), options, links) : forAccount(asked, routeOf(routes, asked), options);
  });
}

/** What an account may ask, by method and path. */
function routesOf(service: FriendService, clock: Clock): AccountRoutes {
  const [searches, asks] = [new RateLimiter(TRIES, MINUTE_MS, clock), new RateLimiter(TRIES, MINUTE_MS, clock)];
  const [reaching, counting, often] = [new RateLimiter(SELDOM, HOUR_MS, clock), new RateLimiter(SELDOM, HOUR_MS, clock), new RateLimiter(OFTEN, HOUR_MS, clock)];
  const toPlayer = (deed: (me: FriendPerson, player: PublicKey) => Promise<FriendDeedDone | FriendRefusal>): AccountRoute["run"] =>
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

  return new Map([
    ["GET /friends", { limits: [often], run: async ({ id }) => ok(await service.lists(id)) }],
    ["GET /friends/invited", { limits: [counting], run: async ({ id }) => ok(await service.invited(id)) }],
    ["GET /friends/find", { limits: [searches], run: async (_me, { url }) => ok(await service.find(url.searchParams.get("name") ?? "")) }],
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
async function behindLink(request: IncomingMessage, code: string, { service, trustProxy }: FriendRoutesOptions, links: RateLimiter): Promise<Answer> {
  if (!links.check(clientIp(request, trustProxy))) return refused(429, "rate_limited");
  return ok(await service.ownerOf(code));
}
