import { league, parsePublicKey } from "@domino-poker/shared";
import { z } from "zod";

import type { AuthService } from "../auth/AuthService.js";
import { accepted, accountOf, forAccount, framed, ok, posted, refused, routeOf, type AccountRoute, type AccountRoutes, type Answer, type Asked } from "../http/accountFrame.js";
import { clientIp } from "../http/httpUtils.js";
import { RateLimiter } from "../http/rateLimiter.js";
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
  readonly trustProxy: boolean;
}

/** Of one account: a page asks with every visit to the lobby, after every game and for every card. */
const REQUESTS_PER_HOUR = 1_200;
const HOUR_MS = 60 * 60_000;
/** Of the guests at one address: as many as there are of the cards themselves (`/profile/<key>`), which a page asks for with this. */
const CARDS_FOR_GUESTS = 120;
const CARDS_WINDOW_MS = 15 * 60_000;
const PLAYER = "/league/player/";

/** Only what the schema names goes out. */
const shown = <T extends object>(schema: z.ZodType<T>, answer: T): Answer => ok(schema.parse(answer));

/** What only an account may ask. */
function routesOf(pages: LeagueRoutesOptions["pages"], limiter: RateLimiter): AccountRoutes {
  const read = (run: AccountRoute["run"]): AccountRoute => ({ limits: [limiter], run });
  return new Map([
    ["GET /league/me", read(async ({ id }) => shown(league.myLeagueSchema, await pages.mine(id)))],
    ["GET /league/group", read(async ({ id }) => shown(league.leagueGroupSchema, await pages.group(id)))],
    // Every room has a UUID for its id, so what is none names no match, and the database is not asked.
    ["GET /league/rating", read(({ id }, { url }) => accepted(z.uuid(), url.searchParams.get("match"), async (match) => shown(league.gameRatingSchema, await pages.rating(id, match))))],
    [
      "POST /league/seen",
      posted(limiter, league.sawWeekSchema, async (me, { week }) => {
        await pages.saw(me, week);
        return shown(league.sawAnswerSchema, { read: true });
      })
    ]
  ]);
}

async function cardOf(me: string | undefined, text: string, pages: LeagueRoutesOptions["pages"]): Promise<Answer> {
  const key = parsePublicKey(text);
  const card = key === null ? undefined : await pages.player(me, key);
  return card === undefined ? refused(404, "not_found") : shown(league.leaguePlayerSchema, card);
}

interface Limits {
  readonly accounts: RateLimiter;
  readonly guests: RateLimiter;
}

/** For a guest too, as the rest of a player's card is. */
async function replyWithCard({ request, url }: Asked, { auth, pages, trustProxy }: LeagueRoutesOptions, { accounts, guests }: Limits): Promise<Answer> {
  const me = (await accountOf(request, auth))?.id;
  const mayAsk = me === undefined ? guests.check(clientIp(request, trustProxy)) : accounts.check(me);
  return mayAsk ? cardOf(me, url.pathname.slice(PLAYER.length), pages) : refused(429, "rate_limited");
}

export function createLeagueHandler(options: LeagueRoutesOptions): ApiHandler {
  const { pages, clock } = options;
  const limits = { accounts: new RateLimiter(REQUESTS_PER_HOUR, HOUR_MS, clock), guests: new RateLimiter(CARDS_FOR_GUESTS, CARDS_WINDOW_MS, clock) };
  const routes = routesOf(pages, limits.accounts);
  return framed({ ...options, name: "league", owns: /^\/league\//u }, (asked) => {
    const isCard = asked.request.method === "GET" && asked.url.pathname.startsWith(PLAYER);
    return isCard ? replyWithCard(asked, options, limits) : forAccount(asked, routeOf(routes, asked), options);
  });
}
