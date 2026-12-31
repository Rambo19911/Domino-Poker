import type { IncomingMessage } from "node:http";

import {
  answerApplicationSchema,
  coinRequestSchema,
  declineRequestSchema,
  depositCoinsSchema,
  disbandTeamSchema,
  foundTeamSchema,
  giveCoinsSchema,
  grantRequestsSchema,
  readTeamChatSchema,
  removeMemberSchema,
  requestCoinsSchema,
  sawSchema,
  sayInTeamSchema,
  teamCommandSchema,
  teamMemberSchema,
  translateTeamLineSchema,
  type FreeName,
  type KeptChat,
  type MyTeam,
  type PublicKey,
  type TeamBehindLink,
  type TeamHistory,
  type TeamList,
  type TeamRefusal,
  type TeamRefused,
  type TeamTable
} from "@domino-poker/shared";
import type { z } from "zod";

import type { AuthService } from "../auth/AuthService.js";
import { NOT_TRANSLATED, type PrivateTranslation } from "../chat/privateTranslate.js";
import { WritingPace } from "../chat/WritingPace.js";
import { failureKind } from "../cup/failureKind.js";
import { applyCors, bearerToken, clientIp, writeJson } from "../http/httpUtils.js";
import { RateLimiter } from "../http/rateLimiter.js";
import { readJsonBody } from "../http/readJsonBody.js";
import type { ApiHandler } from "../httpServer.js";
import type { ProfileStore } from "../storage/ProfileStore.js";
import type { ReadUpTo, Said, TeamChatStore } from "../storage/TeamChatStore.js";
import type { Deposited, Done, Founded, Invested, Left, Removed, Requested, WalletFull } from "../storage/TeamStore.js";
import type { Clock } from "../timers/TurnTimerScheduler.js";
import type { TeamChat } from "./TeamChat.js";
import type { NotReady, TeamService } from "./TeamService.js";

/** `/teams`, as `@domino-poker/shared` describes it (`teams/protocol.ts`): its bodies, its answers and its refusals. */
export interface TeamRoutesOptions {
  readonly auth: Pick<AuthService, "resolveToken">;
  readonly service: TeamService;
  readonly chat: TeamChat;
  /** The words of a line, for whoever may read it. */
  readonly lines: Pick<TeamChatStore, "wordsOf">;
  readonly translation: Pick<PrivateTranslation, "translateFor">;
  readonly accounts: Pick<ProfileStore, "getProfileByKey">;
  /** The switch `teams`. */
  readonly isOn: () => boolean;
  readonly webOrigins: readonly string[];
  readonly clock: Clock;
  readonly dev: boolean;
  /** Whether a proxy says from which address a guest comes. Else all guests behind one are counted as one. */
  readonly trustProxy?: boolean;
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
/** Of one account in an hour: teams asked to let it in. */
const APPLICATIONS = 20;
/** What the whole team reads in its chat and its books, all of it together. */
const TOLD = 60;
/** Answering those who ask, and taking back: the leader must be able to do that with them all. */
const OFTEN = 1_200;
/** Saying that lines were seen: once in two seconds, all the time. */
const MARKS = 1_800;
/** Reading, counted apart: whoever has read too much can still answer those who ask. */
const READS = 1_200;
/** Of one address in a minute: guests who open a leader's link, and, counted apart, those who look at the table. */
const GUESTS = 10;

interface Reply {
  readonly status: number;
  readonly body: unknown;
}
const ok = (body: Shown): Reply => ({ status: 200, body });
const refused = (status: number, error: string): Reply => ({ status, body: { error } });

/** What was done, in fields that others may read: nothing with an account's id fits in here. */
type Deed = Done | Founded | Left | Pick<Removed, "share"> | Deposited | Invested | Requested | Said | Pick<ReadUpTo, "readSeq"> | { readonly read: true };
type Answer = Deed | TeamRefusal | NotReady | WalletFull;
/** What is read. */
type Shown = MyTeam | TeamHistory | TeamList | TeamBehindLink | TeamTable | FreeName | KeptChat;

function replyTo(answer: Answer): Reply {
  if (answer === "switched_off") return refused(503, answer);
  if (typeof answer === "string") return refused(409, answer);
  if ("notReady" in answer) return { status: 409, body: { error: "not_ready", ...answer } satisfies TeamRefused };
  if ("walletFull" in answer) return { status: 409, body: { error: "wallet_full", ...answer } satisfies TeamRefused };
  return { status: 200, body: answer };
}

/** Counts by the account. */
type Limiter = Pick<RateLimiter, "check">;

interface Route {
  readonly limiter: Limiter;
  readonly run: (me: string, request: IncomingMessage, asked: URLSearchParams) => Promise<Reply>;
}

/** `answer` to a body that `schema` accepts. `me`: the account of the token. */
function posted<Body>(limiter: Limiter, schema: z.ZodType<Body>, answer: (me: string, body: Body) => Promise<Reply>): Route {
  const run: Route["run"] = async (me, request) => {
    const read = await readJsonBody(request);
    const body = schema.safeParse(read.ok ? read.value : undefined);
    return body.success ? answer(me, body.data) : refused(400, "invalid_input");
  };
  return { limiter, run };
}
const route = <Body>(limiter: Limiter, schema: z.ZodType<Body>, deed: (me: string, body: Body) => Promise<Answer>): Route =>
  posted(limiter, schema, async (me, body) => replyTo(await deed(me, body)));

/** Translating has no limit but the characters of the whole game. */
const NO_LIMIT: Limiter = { check: () => true };

/** The words are read, and the database is let go, before the outside service is asked. */
async function translated({ lines, translation, clock }: TeamRoutesOptions, me: string, { teamId, seq, targetLanguage }: z.infer<typeof translateTeamLineSchema>): Promise<Reply> {
  const line = { id: `team ${teamId} ${seq}`, read: () => lines.wordsOf({ userId: me, teamId }, seq, clock()) };
  const answer = await translation.translateFor(line, targetLanguage);
  return typeof answer === "string" ? refused(NOT_TRANSLATED[answer], answer) : { status: 200, body: answer };
}

/** The `at` of a row, in milliseconds. */
const MOMENT = /^\d{1,15}$/u;

async function chatOf(chat: TeamChat, me: string): Promise<Reply> {
  const kept = await chat.read(me);
  return kept === "not_member" ? replyTo(kept) : ok(kept);
}

async function booksOf(service: TeamService, me: string, before: string | null): Promise<Reply> {
  if (before !== null && !MOMENT.test(before)) return refused(400, "invalid_input");
  const page = await service.history(me, before === null ? undefined : Number(before));
  return page === "not_member" ? replyTo(page) : ok(page);
}

const LINK = "/teams/by-invite/";
const TABLE = "/teams/table";

interface Limits {
  readonly reading: RateLimiter;
  /** They count by the address. */
  readonly links: RateLimiter;
  readonly tables: RateLimiter;
}

function routesOf(options: TeamRoutesOptions, { reading }: Pick<Limits, "reading">): ReadonlyMap<string, Route> {
  const { service, chat, accounts, clock } = options;
  const [applying, told, often] = [new RateLimiter(APPLICATIONS, HOUR_MS, clock), new RateLimiter(TOLD, HOUR_MS, clock), new RateLimiter(OFTEN, HOUR_MS, clock)];
  const toRead = (run: (me: string, asked: URLSearchParams) => Promise<Reply>): Route => ({ limiter: reading, run: (me, _request, asked) => run(me, asked) });
  /** For a key nobody has, an id nobody has: the answer is that about somebody who is gone, and comes after "not_leader". */
  const idOf = async (player: PublicKey): Promise<string> => (await accounts.getProfileByKey(player))?.userId ?? "";

  return new Map<string, Route>([
    ["GET /teams/mine", toRead(async (me) => ok(await service.mine(me)))],
    ["GET /teams/list", toRead(async (me) => ok(await service.list(me)))],
    ["GET /teams/free", toRead(async (_me, asked) => ok(await service.free(asked.get("name"), asked.get("tag"))))],
    ["GET /teams/history", toRead((me, asked) => booksOf(service, me, asked.get("before")))],
    ["GET /teams/chat", toRead((me) => chatOf(chat, me))],
    ["POST /teams/chat", route(new WritingPace(clock), sayInTeamSchema, (me, { teamId, pressId, text }) => chat.say({ userId: me, teamId, sentId: pressId, text }))],
    ["POST /teams/chat/read", route(new RateLimiter(MARKS, HOUR_MS, clock), readTeamChatSchema, (me, { teamId, seq }) => chat.readUpTo({ userId: me, teamId }, seq))],
    ["POST /teams/chat/translate", posted(NO_LIMIT, translateTeamLineSchema, (me, line) => translated(options, me, line))],
    [
      "POST /teams/seen",
      route(often, sawSchema, async (me, saw) => {
        if ("ended" in saw) await service.sawEnding(me, saw.ended);
        else await ("day" in saw ? service.sawIncome(me, saw.teamId, saw.day) : service.sawLevel(me, saw.teamId, saw.level));
        return { read: true };
      })
    ],
    ["POST /teams/create", route(told, foundTeamSchema, (me, wish) => service.found(me, wish))],
    ["POST /teams/apply", route(applying, teamCommandSchema, (me, { teamId }) => service.apply(me, teamId))],
    ["POST /teams/apply/cancel", route(often, teamCommandSchema, (me, { teamId }) => service.cancelApplication(me, teamId))],
    [
      "POST /teams/apply/read",
      route(often, teamCommandSchema, async (me, { teamId }) => {
        await service.sawRefusal(me, teamId);
        return { read: true };
      })
    ],
    [
      "POST /teams/applications/answer",
      route(often, answerApplicationSchema, async (me, { teamId, player, accept }) => {
        const answer = { leaderId: me, teamId, applicantId: await idOf(player) };
        return accept ? service.letIn(answer) : service.refuse(answer);
      })
    ],
    ["POST /teams/leave", route(told, teamCommandSchema, (me, { teamId }) => service.leave(me, teamId))],
    ["POST /teams/keep", route(told, teamCommandSchema, (me, { teamId }) => service.keep(me, teamId))],
    ["POST /teams/disband", route(told, disbandTeamSchema, (me, { teamId, on }) => (on ? service.disband(me, teamId) : service.callOff(me, teamId)))],
    ["POST /teams/leader", route(told, teamMemberSchema, async (me, { teamId, player }) => service.handOver({ leaderId: me, teamId, memberId: await idOf(player) }))],
    [
      "POST /teams/remove",
      route(told, removeMemberSchema, async (me, { teamId, player, reason = null }) => service.remove({ leaderId: me, teamId, memberId: await idOf(player), reason }))
    ],
    ["POST /teams/deposit", route(told, depositCoinsSchema, (me, coins) => service.deposit({ ...coins, userId: me }))],
    ["POST /teams/invest", route(told, depositCoinsSchema, (me, coins) => service.invest({ ...coins, userId: me }))],
    ["POST /teams/request", route(told, requestCoinsSchema, (me, wish) => service.request({ ...wish, userId: me }))],
    ["POST /teams/request/cancel", route(often, coinRequestSchema, (me, { teamId, requestId }) => service.cancelRequest(me, teamId, requestId))],
    ["POST /teams/decline", route(often, declineRequestSchema, (me, { reason: answer = null, ...request }) => service.decline({ ...request, leaderId: me, answer }))],
    ["POST /teams/grant", route(often, grantRequestsSchema, (me, approval) => service.grant({ ...approval, leaderId: me }))],
    [
      "POST /teams/give",
      // Nobody is not everybody: `null` comes from the page alone.
      route(told, giveCoinsSchema, async (me, { player, ...gift }) => service.give({ ...gift, leaderId: me, memberId: player === null ? null : await idOf(player) }))
    ]
  ]);
}

/** Who asks, by the token; `undefined` is a guest. */
async function accountOf(request: IncomingMessage, { auth }: TeamRoutesOptions): Promise<string | undefined> {
  const token = bearerToken(request);
  return token === undefined ? undefined : (await auth.resolveToken(token))?.id;
}

async function forAccount(request: IncomingMessage, { pathname, searchParams }: URL, options: TeamRoutesOptions, routes: ReadonlyMap<string, Route>): Promise<Reply> {
  const wanted = routes.get(`${request.method} ${pathname}`);
  if (wanted === undefined) return refused(404, "not_found");
  if (!options.isOn()) return replyTo("switched_off");
  const me = await accountOf(request, options);
  if (me === undefined) return refused(401, "unauthorized");
  return wanted.limiter.check(me) ? wanted.run(me, request, searchParams) : refused(429, "rate_limited");
}

/** What guests read too. */
interface OpenRoute {
  readonly guests: RateLimiter;
  readonly read: (me: string | undefined) => Promise<Shown>;
}

function openRouteOf(request: IncomingMessage, { pathname }: URL, { service }: TeamRoutesOptions, { links, tables }: Limits): OpenRoute | undefined {
  if (request.method !== "GET") return undefined;
  if (pathname === TABLE) return { guests: tables, read: (me) => service.table(me) };
  // They are asked to register with the name of the team whose link it is.
  return pathname.startsWith(LINK) ? { guests: links, read: (me) => service.behindLink(pathname.slice(LINK.length), me) } : undefined;
}

async function forEverybody(request: IncomingMessage, { guests, read }: OpenRoute, options: TeamRoutesOptions, { reading }: Limits): Promise<Reply> {
  if (!options.isOn()) return replyTo("switched_off");
  const me = await accountOf(request, options);
  const isInTime = me === undefined ? guests.check(clientIp(request, options.trustProxy ?? false)) : reading.check(me);
  return isInTime ? ok(await read(me)) : refused(429, "rate_limited");
}

export function createTeamHandler(options: TeamRoutesOptions): ApiHandler {
  const limits: Limits = { reading: new RateLimiter(READS, HOUR_MS, options.clock), links: new RateLimiter(GUESTS, MINUTE_MS, options.clock), tables: new RateLimiter(GUESTS, MINUTE_MS, options.clock) };
  const routes = routesOf(options, limits);

  return async (request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    if (!url.pathname.startsWith("/teams/")) return false;
    applyCors(request, response, options.webOrigins, options.dev);
    if (request.method === "OPTIONS") {
      response.writeHead(204);
      response.end();
      return true;
    }
    try {
      const open = openRouteOf(request, url, options, limits);
      const { status, body } = await (open === undefined ? forAccount(request, url, options, routes) : forEverybody(request, open, options, limits));
      writeJson(response, status, body);
    } catch (error) {
      // Never the error itself: a database error quotes the row, and the row has the accounts' ids.
      console.error(`[teams] route failed: ${failureKind(error)}`);
      if (!response.headersSent) writeJson(response, 500, { error: "internal_error" });
    }
    return true;
  };
}
