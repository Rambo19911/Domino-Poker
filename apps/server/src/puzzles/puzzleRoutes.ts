import { answerPracticeSchema, answerPuzzleSchema, puzzleIdSchema, type PuzzleRefusal } from "@domino-poker/shared";
import type { z } from "zod";

import type { AuthService } from "../auth/AuthService.js";
import { accepted, accountRoutes, ok, posted, refused, type AccountRoute, type AccountRoutes, type Answer } from "../http/accountFrame.js";
import { RateLimiter } from "../http/rateLimiter.js";
import type { ApiHandler } from "../httpServer.js";
import type { Clock } from "../timers/TurnTimerScheduler.js";
import { answeredSchema, daySchema, practiceSchema, type PuzzleService } from "./PuzzleService.js";

/** `/daily/puzzles`, as `@domino-poker/shared` describes it (`puzzles.ts`): its bodies, its answers and its refusals. */
export interface PuzzleRoutesOptions {
  readonly auth: Pick<AuthService, "resolveToken">;
  readonly service: Pick<PuzzleService, "today" | "answer" | "nextToPractise" | "practise">;
  /** Whether the switch of the puzzles is on now. */
  readonly isOn: () => boolean;
  readonly webOrigins: readonly string[];
  readonly clock: Clock;
  readonly dev: boolean;
}

const PATH = "/daily/puzzles";
/** Of one account: a page asks with every visit to the lobby. */
const REQUESTS_PER_HOUR = 1_200;
const HOUR_MS = 60 * 60_000;

const afterSchema = puzzleIdSchema.nullable();

/** Only what `schema` names goes out. */
const told = (schema: z.ZodType<object>, said: object | PuzzleRefusal): Answer => (typeof said === "string" ? refused(409, said) : ok(schema.parse(said)));

function routesOf({ service, clock }: PuzzleRoutesOptions): AccountRoutes {
  const limiter = new RateLimiter(REQUESTS_PER_HOUR, HOUR_MS, clock);
  const read = (run: AccountRoute["run"]): AccountRoute => ({ limits: [limiter], run });
  return new Map([
    [`GET ${PATH}`, read(async ({ id }) => told(daySchema, await service.today(id)))],
    [`POST ${PATH}/answer`, posted(limiter, answerPuzzleSchema, async (me, sent) => told(answeredSchema, await service.answer(me, sent)))],
    [`GET ${PATH}/practice`, read((_me, { url }) => accepted(afterSchema, url.searchParams.get("after"), async (after) => told(practiceSchema, await service.nextToPractise(after))))],
    [`POST ${PATH}/practice`, posted(limiter, answerPracticeSchema, async (_me, sent) => told(practiceSchema, await service.practise(sent)))]
  ]);
}

/** Every other path under `/daily/` is left to the daily tasks' handler, which claims them all: this one has to be asked before it. */
export const createPuzzleHandler = (options: PuzzleRoutesOptions): ApiHandler => accountRoutes({ ...options, name: "puzzles", owns: /^\/daily\/puzzles(\/|$)/u }, routesOf(options));
