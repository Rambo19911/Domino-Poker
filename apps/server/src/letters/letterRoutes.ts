import type { IncomingMessage } from "node:http";

import {
  answerLetterSchema,
  LETTER_REFUSALS,
  letterNumberSchema,
  lettersFromSchema,
  publicKeySchema,
  readLettersSchema,
  reportLetterSchema,
  sendLetterSchema,
  translateLetterSchema,
  type LetterRefusal
} from "@domino-poker/shared";
import type { z } from "zod";

import type { AuthService } from "../auth/AuthService.js";
import { NOT_TRANSLATED, type PrivateTranslation } from "../chat/privateTranslate.js";
import { WritingPace } from "../chat/WritingPace.js";
import { failureKind } from "../cup/failureKind.js";
import { applyCors, bearerToken, writeJson } from "../http/httpUtils.js";
import { RateLimiter } from "../http/rateLimiter.js";
import { readJsonBody } from "../http/readJsonBody.js";
import type { ApiHandler } from "../httpServer.js";
import type { Clock } from "../timers/TurnTimerScheduler.js";
import type { LetterService } from "./LetterService.js";

/** `/letters`, as `@domino-poker/shared` describes it (`letters.ts`): its bodies, its answers and its refusals. */
export interface LetterRoutesOptions {
  readonly auth: Pick<AuthService, "resolveToken">;
  readonly service: LetterService;
  readonly translation: Pick<PrivateTranslation, "translateFor">;
  /** The switch `letters`. */
  readonly isOn: () => boolean;
  readonly webOrigins: readonly string[];
  readonly clock: Clock;
  readonly dev: boolean;
}

/** Of one account in an hour. */
const HOUR_MS = 60 * 60_000;
/** Reading, and answering those who ask. */
const OFTEN = 1_200;
/** Saying that letters were seen: once in two seconds, all the time. */
const MARKS = 1_800;
/** Choosing who may write, and reports. */
const CHOICES = 60;

interface Reply {
  readonly status: number;
  readonly body: unknown;
}
const refused = (status: number, error: string): Reply => ({ status, body: { error } });

const isRefusal = (answer: object | LetterRefusal): answer is LetterRefusal => LETTER_REFUSALS.some((refusal) => refusal === answer);
/** `undefined`: it is not there for whoever asks. */
function replyTo(answer: object | LetterRefusal | undefined): Reply {
  if (answer === undefined) return refused(404, "not_found");
  return isRefusal(answer) ? refused(409, answer) : { status: 200, body: answer };
}

interface Route {
  /** Counts by the account. */
  readonly limiter: Pick<RateLimiter, "check">;
  readonly run: (me: string, request: IncomingMessage, url: URL) => Promise<Reply>;
}

/** `answer` to a body that `schema` accepts. `me`: the account of the token. */
function posted<Body>(limiter: Route["limiter"], schema: z.ZodType<Body>, answer: (me: string, body: Body) => Promise<Reply>): Route {
  const run: Route["run"] = async (me, request) => {
    const read = await readJsonBody(request);
    const body = schema.safeParse(read.ok ? read.value : undefined);
    return body.success ? answer(me, body.data) : refused(400, "invalid_input");
  };
  return { limiter, run };
}

/** Translating has no limit but the characters of the whole game. */
const NO_LIMIT: Route["limiter"] = { check: () => true };

const WITH = "/letters/with/";

async function talkBehind(service: LetterService, me: string, { pathname, searchParams }: URL): Promise<Reply> {
  const player = publicKeySchema.safeParse(pathname.slice(WITH.length));
  if (!player.success) return replyTo(undefined);
  const asked = searchParams.get("before");
  const before = letterNumberSchema.nullable().safeParse(asked === null ? null : Number(asked));
  return before.success ? replyTo(await service.talkWith(me, player.data, before.data)) : refused(400, "invalid_input");
}

function routesOf({ service, translation, clock }: LetterRoutesOptions): ReadonlyMap<string, Route> {
  const reading = new RateLimiter(OFTEN, HOUR_MS, clock);
  return new Map<string, Route>([
    ["GET /letters", { limiter: reading, run: async (me) => replyTo(await service.lists(me)) }],
    [`GET ${WITH}`, { limiter: reading, run: (me, _request, url) => talkBehind(service, me, url) }],
    ["POST /letters/send", posted(new WritingPace(clock), sendLetterSchema, async (me, letter) => replyTo(await service.send(me, letter)))],
    ["POST /letters/read", posted(new RateLimiter(MARKS, HOUR_MS, clock), readLettersSchema, async (userId, { threadId, seq }) => replyTo(await service.readUpTo({ userId, threadId }, seq)))],
    ["POST /letters/answer", posted(new RateLimiter(OFTEN, HOUR_MS, clock), answerLetterSchema, async (userId, { threadId, accept }) => replyTo(await service.answer({ userId, threadId }, accept)))],
    ["POST /letters/settings", posted(new RateLimiter(CHOICES, HOUR_MS, clock), lettersFromSchema, async (me, { from }) => replyTo(await service.choose(me, from)))],
    ["POST /letters/report", posted(new RateLimiter(CHOICES, HOUR_MS, clock), reportLetterSchema, async (userId, { threadId, reason }) => replyTo(await service.report({ userId, threadId }, reason)))],
    [
      "POST /letters/translate",
      posted(NO_LIMIT, translateLetterSchema, async (userId, { threadId, seq, targetLanguage }) => {
        // The words are read, and the database is let go, before the outside service is asked.
        const letter = { id: `letter ${threadId} ${seq}`, read: () => service.wordsOf({ userId, threadId }, seq) };
        const answer = await translation.translateFor(letter, targetLanguage);
        return typeof answer === "string" ? refused(NOT_TRANSLATED[answer], answer) : { status: 200, body: answer };
      })
    ]
  ]);
}

async function forAccount(request: IncomingMessage, url: URL, { auth, isOn }: LetterRoutesOptions, routes: ReadonlyMap<string, Route>): Promise<Reply> {
  const route = routes.get(`${request.method} ${url.pathname.startsWith(WITH) ? WITH : url.pathname}`);
  if (route === undefined) return refused(404, "not_found");
  if (!isOn()) return refused(503, "switched_off");
  const token = bearerToken(request);
  const me = token === undefined ? undefined : (await auth.resolveToken(token))?.id;
  if (me === undefined) return refused(401, "unauthorized");
  return route.limiter.check(me) ? route.run(me, request, url) : refused(429, "rate_limited");
}

export function createLetterHandler(options: LetterRoutesOptions): ApiHandler {
  const routes = routesOf(options);

  return async (request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    if (url.pathname !== "/letters" && !url.pathname.startsWith("/letters/")) return false;
    applyCors(request, response, options.webOrigins, options.dev);
    if (request.method === "OPTIONS") {
      response.writeHead(204);
      response.end();
      return true;
    }
    try {
      const { status, body } = await forAccount(request, url, options, routes);
      writeJson(response, status, body);
    } catch (error) {
      // Never the error itself: a database error quotes the row, and the row has the words and the accounts' ids.
      console.error(`[letters] route failed: ${failureKind(error)}`);
      if (!response.headersSent) writeJson(response, 500, { error: "internal_error" });
    }
    return true;
  };
}
