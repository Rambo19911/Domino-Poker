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
import type { AuthService } from "../auth/AuthService.js";
import { NOT_TRANSLATED, type PrivateTranslation } from "../chat/privateTranslate.js";
import { WritingPace } from "../chat/WritingPace.js";
import { accepted, forAccount, framed, NO_LIMIT, ok, posted, refused, routeOf, type AccountRoutes, type Answer } from "../http/accountFrame.js";
import { RateLimiter } from "../http/rateLimiter.js";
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

const isRefusal = (answer: object | LetterRefusal): answer is LetterRefusal => LETTER_REFUSALS.some((refusal) => refusal === answer);
/** `undefined`: it is not there for whoever asks. */
function replyTo(answer: object | LetterRefusal | undefined): Answer {
  if (answer === undefined) return refused(404, "not_found");
  return isRefusal(answer) ? refused(409, answer) : ok(answer);
}

const WITH = "/letters/with/";

async function talkBehind(service: LetterService, me: string, { pathname, searchParams }: URL): Promise<Answer> {
  const player = publicKeySchema.safeParse(pathname.slice(WITH.length));
  if (!player.success) return replyTo(undefined);
  const asked = searchParams.get("before");
  return accepted(letterNumberSchema.nullable(), asked === null ? null : Number(asked), async (before) => replyTo(await service.talkWith(me, player.data, before)));
}

function routesOf({ service, translation, clock }: LetterRoutesOptions): AccountRoutes {
  const reading = new RateLimiter(OFTEN, HOUR_MS, clock);
  return new Map([
    ["GET /letters", { limits: [reading], run: async ({ id }) => replyTo(await service.lists(id)) }],
    // `{ met }`: people, as `personSchema` has them.
    ["GET /letters/met", { limits: [reading], run: async ({ id }) => ok(await service.metToday(id)) }],
    [`GET ${WITH}`, { limits: [reading], run: ({ id }, { url }) => talkBehind(service, id, url) }],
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
        return typeof answer === "string" ? refused(NOT_TRANSLATED[answer], answer) : ok(answer);
      })
    ]
  ]);
}

export function createLetterHandler(options: LetterRoutesOptions): ApiHandler {
  const routes = routesOf(options);
  return framed({ ...options, name: "letters", owns: /^\/letters(\/|$)/u }, (asked) => {
    const route = asked.url.pathname.startsWith(WITH) ? routes.get(`${asked.request.method} ${WITH}`) : routeOf(routes, asked);
    return forAccount(asked, route, options);
  });
}
