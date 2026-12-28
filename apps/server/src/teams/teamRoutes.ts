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
  removeMemberSchema,
  requestCoinsSchema,
  teamCommandSchema,
  teamMemberSchema,
  type PublicKey,
  type TeamRefusal,
  type TeamRefused
} from "@domino-poker/shared";
import type { z } from "zod";

import type { AuthService } from "../auth/AuthService.js";
import { failureKind } from "../cup/failureKind.js";
import { applyCors, bearerToken, writeJson } from "../http/httpUtils.js";
import { RateLimiter } from "../http/rateLimiter.js";
import { readJsonBody } from "../http/readJsonBody.js";
import type { ApiHandler } from "../httpServer.js";
import type { ProfileStore } from "../storage/ProfileStore.js";
import type { Deposited, Done, Founded, Left, Removed, Requested, WalletFull } from "../storage/TeamStore.js";
import type { Clock } from "../timers/TurnTimerScheduler.js";
import type { NotReady, TeamService } from "./TeamService.js";

/** `/teams`, as `@domino-poker/shared` describes it (`teams/protocol.ts`): its bodies, its answers and its refusals. */
export interface TeamRoutesOptions {
  readonly auth: Pick<AuthService, "resolveToken">;
  readonly service: TeamService;
  readonly accounts: Pick<ProfileStore, "getProfileByKey">;
  /** The switch `teams`. */
  readonly isOn: () => boolean;
  readonly webOrigins: readonly string[];
  readonly clock: Clock;
  readonly dev: boolean;
}

const HOUR_MS = 60 * 60_000;
/** Of one account in an hour: teams asked to let it in. */
const APPLICATIONS = 20;
/** What the whole team reads in its chat and its books, all of it together. */
const TOLD = 60;
/** Answering those who ask, and taking back: the leader must be able to do that with them all. */
const OFTEN = 1_200;

interface Reply {
  readonly status: number;
  readonly body: unknown;
}
const refused = (status: number, error: string): Reply => ({ status, body: { error } });

/** What was done, in fields that others may read: nothing with an account's id fits in here. */
type Deed = Done | Founded | Left | Pick<Removed, "share"> | Deposited | Requested | { readonly read: true };
type Answer = Deed | TeamRefusal | NotReady | WalletFull;

function replyTo(answer: Answer): Reply {
  if (answer === "switched_off") return refused(503, answer);
  if (typeof answer === "string") return refused(409, answer);
  if ("notReady" in answer) return { status: 409, body: { error: "not_ready", ...answer } satisfies TeamRefused };
  if ("walletFull" in answer) return { status: 409, body: { error: "wallet_full", ...answer } satisfies TeamRefused };
  return { status: 200, body: answer };
}

interface Route {
  /** Counts by the account. */
  readonly limiter: RateLimiter;
  readonly run: (me: string, request: IncomingMessage) => Promise<Reply>;
}

/** `deed` with a body that `schema` accepts. `me`: the account of the token. */
function route<Body>(limiter: RateLimiter, schema: z.ZodType<Body>, deed: (me: string, body: Body) => Promise<Answer>): Route {
  const run: Route["run"] = async (me, request) => {
    const read = await readJsonBody(request);
    const body = schema.safeParse(read.ok ? read.value : undefined);
    return body.success ? replyTo(await deed(me, body.data)) : refused(400, "invalid_input");
  };
  return { limiter, run };
}

function routesOf({ service, accounts, clock }: TeamRoutesOptions): ReadonlyMap<string, Route> {
  const [applying, told, often] = [new RateLimiter(APPLICATIONS, HOUR_MS, clock), new RateLimiter(TOLD, HOUR_MS, clock), new RateLimiter(OFTEN, HOUR_MS, clock)];
  /** For a key nobody has, an id nobody has: the answer is that about somebody who is gone, and comes after "not_leader". */
  const idOf = async (player: PublicKey): Promise<string> => (await accounts.getProfileByKey(player))?.userId ?? "";

  return new Map<string, Route>([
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

async function reply(request: IncomingMessage, wanted: Route | undefined, { auth, isOn }: TeamRoutesOptions): Promise<Reply> {
  if (wanted === undefined) return refused(404, "not_found");
  if (!isOn()) return replyTo("switched_off");
  const token = bearerToken(request);
  const user = token === undefined ? undefined : await auth.resolveToken(token);
  if (user === undefined) return refused(401, "unauthorized");
  return wanted.limiter.check(user.id) ? wanted.run(user.id, request) : refused(429, "rate_limited");
}

export function createTeamHandler(options: TeamRoutesOptions): ApiHandler {
  const routes = routesOf(options);

  return async (request, response) => {
    const path = new URL(request.url ?? "/", "http://localhost").pathname;
    if (!path.startsWith("/teams/")) return false;
    applyCors(request, response, options.webOrigins, options.dev);
    if (request.method === "OPTIONS") {
      response.writeHead(204);
      response.end();
      return true;
    }
    try {
      const { status, body } = await reply(request, routes.get(`${request.method} ${path}`), options);
      writeJson(response, status, body);
    } catch (error) {
      // Never the error itself: a database error quotes the row, and the row has the accounts' ids.
      console.error(`[teams] route failed: ${failureKind(error)}`);
      if (!response.headersSent) writeJson(response, 500, { error: "internal_error" });
    }
    return true;
  };
}
