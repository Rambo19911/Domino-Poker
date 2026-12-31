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
import { accountOf, forAccount, framed, NO_LIMIT, ok, posted, refused, routeOf, type AccountRoute, type AccountRoutes, type Answer, type Asked, type Limiter } from "../http/accountFrame.js";
import { clientIp } from "../http/httpUtils.js";
import { RateLimiter } from "../http/rateLimiter.js";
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

/** What was done, in fields that others may read: nothing with an account's id fits in here. */
type Deed = Done | Founded | Left | Pick<Removed, "share"> | Deposited | Invested | Requested | Said | Pick<ReadUpTo, "readSeq"> | { readonly read: true };
type Outcome = Deed | TeamRefusal | NotReady | WalletFull;
/** What is read. */
type Shown = MyTeam | TeamHistory | TeamList | TeamBehindLink | TeamTable | FreeName | KeptChat;
const shown = (body: Shown): Answer => ok(body);

function replyTo(answer: Outcome): Answer {
  if (answer === "switched_off") return refused(503, answer);
  if (typeof answer === "string") return refused(409, answer);
  if ("notReady" in answer) return [409, { error: "not_ready", ...answer } satisfies TeamRefused];
  if ("walletFull" in answer) return [409, { error: "wallet_full", ...answer } satisfies TeamRefused];
  return ok(answer);
}

const route = <Body>(limiter: Limiter, schema: z.ZodType<Body>, deed: (me: string, body: Body) => Promise<Outcome>): AccountRoute =>
  posted(limiter, schema, async (me, body) => replyTo(await deed(me, body)));

/** The words are read, and the database is let go, before the outside service is asked. */
async function translated({ lines, translation, clock }: TeamRoutesOptions, me: string, { teamId, seq, targetLanguage }: z.infer<typeof translateTeamLineSchema>): Promise<Answer> {
  const line = { id: `team ${teamId} ${seq}`, read: () => lines.wordsOf({ userId: me, teamId }, seq, clock()) };
  const answer = await translation.translateFor(line, targetLanguage);
  return typeof answer === "string" ? refused(NOT_TRANSLATED[answer], answer) : ok(answer);
}

/** The `at` of a row, in milliseconds. */
const MOMENT = /^\d{1,15}$/u;

async function chatOf(chat: TeamChat, me: string): Promise<Answer> {
  const kept = await chat.read(me);
  return kept === "not_member" ? replyTo(kept) : shown(kept);
}

async function booksOf(service: TeamService, me: string, before: string | null): Promise<Answer> {
  if (before !== null && !MOMENT.test(before)) return refused(400, "invalid_input");
  const page = await service.history(me, before === null ? undefined : Number(before));
  return page === "not_member" ? replyTo(page) : shown(page);
}

const LINK = "/teams/by-invite/";
const TABLE = "/teams/table";

interface Limits {
  readonly reading: RateLimiter;
  /** They count by the address. */
  readonly links: RateLimiter;
  readonly tables: RateLimiter;
}

function routesOf(options: TeamRoutesOptions, { reading }: Pick<Limits, "reading">): AccountRoutes {
  const { service, chat, accounts, clock } = options;
  const [applying, told, often] = [new RateLimiter(APPLICATIONS, HOUR_MS, clock), new RateLimiter(TOLD, HOUR_MS, clock), new RateLimiter(OFTEN, HOUR_MS, clock)];
  const toRead = (run: (me: string, asked: URLSearchParams) => Promise<Answer>): AccountRoute => ({ limits: [reading], run: ({ id }, { url }) => run(id, url.searchParams) });
  /** For a key nobody has, an id nobody has: the answer is that about somebody who is gone, and comes after "not_leader". */
  const idOf = async (player: PublicKey): Promise<string> => (await accounts.getProfileByKey(player))?.userId ?? "";

  return new Map([
    ["GET /teams/mine", toRead(async (me) => shown(await service.mine(me)))],
    ["GET /teams/list", toRead(async (me) => shown(await service.list(me)))],
    ["GET /teams/free", toRead(async (_me, asked) => shown(await service.free(asked.get("name"), asked.get("tag"))))],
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

/** What guests read too. */
interface OpenRoute {
  readonly guests: RateLimiter;
  readonly read: (me: string | undefined) => Promise<Shown>;
}

function openRouteOf({ request, url: { pathname } }: Asked, { service }: TeamRoutesOptions, { links, tables }: Limits): OpenRoute | undefined {
  if (request.method !== "GET") return undefined;
  if (pathname === TABLE) return { guests: tables, read: (me) => service.table(me) };
  // They are asked to register with the name of the team whose link it is.
  return pathname.startsWith(LINK) ? { guests: links, read: (me) => service.behindLink(pathname.slice(LINK.length), me) } : undefined;
}

async function forEverybody({ request }: Asked, { guests, read }: OpenRoute, { auth, isOn, trustProxy = false }: TeamRoutesOptions, { reading }: Limits): Promise<Answer> {
  if (!isOn()) return replyTo("switched_off");
  const me = (await accountOf(request, auth))?.id;
  const isInTime = me === undefined ? guests.check(clientIp(request, trustProxy)) : reading.check(me);
  return isInTime ? shown(await read(me)) : refused(429, "rate_limited");
}

export function createTeamHandler(options: TeamRoutesOptions): ApiHandler {
  const limits: Limits = { reading: new RateLimiter(READS, HOUR_MS, options.clock), links: new RateLimiter(GUESTS, MINUTE_MS, options.clock), tables: new RateLimiter(GUESTS, MINUTE_MS, options.clock) };
  const routes = routesOf(options, limits);
  return framed({ ...options, name: "teams", owns: /^\/teams\//u }, (asked) => {
    const open = openRouteOf(asked, options, limits);
    return open === undefined ? forAccount(asked, routeOf(routes, asked), options) : forEverybody(asked, open, options, limits);
  });
}
