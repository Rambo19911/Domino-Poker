import type { IncomingMessage } from "node:http";

import { answerPracticeSchema, answerPuzzleSchema, puzzleIdSchema, type PuzzleRefusal } from "@domino-poker/shared";
import type { z } from "zod";

import type { AuthService } from "../auth/AuthService.js";
import { failureKind } from "../cup/failureKind.js";
import { applyCors, bearerToken, writeJson } from "../http/httpUtils.js";
import { RateLimiter } from "../http/rateLimiter.js";
import { readJsonBody } from "../http/readJsonBody.js";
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

interface Reply {
  readonly status: number;
  readonly body: unknown;
}
const refused = (status: number, error: string): Reply => ({ status, body: { error } });

type Route = (userId: string, request: IncomingMessage) => Promise<Reply>;

const routesOf = (service: PuzzleRoutesOptions["service"]): ReadonlyMap<string, Route> =>
  new Map<string, Route>([
    [`GET ${PATH}`, async (userId) => ({ status: 200, body: daySchema.parse(await service.today(userId)) })],
    [`POST ${PATH}/answer`, async (userId, request) => told(answerPuzzleSchema, await bodyOf(request), (sent) => service.answer(userId, sent), answeredSchema)],
    [`GET ${PATH}/practice`, (_userId, request) => told(afterSchema, urlOf(request).searchParams.get("after"), (after) => service.nextToPractise(after), practiceSchema)],
    [`POST ${PATH}/practice`, async (_userId, request) => told(answerPracticeSchema, await bodyOf(request), (sent) => service.practise(sent), practiceSchema)]
  ]);

const afterSchema = puzzleIdSchema.nullable();

const urlOf = (request: IncomingMessage): URL => new URL(request.url ?? "/", "http://localhost");

async function bodyOf(request: IncomingMessage): Promise<unknown> {
  const read = await readJsonBody(request);
  return read.ok ? read.value : undefined;
}

/** What the service says to `sent`; only what `answer` names goes out. */
async function told<Sent>(asked: z.ZodType<Sent>, sent: unknown, say: (sent: Sent) => Promise<object | PuzzleRefusal>, answer: z.ZodType): Promise<Reply> {
  const read = asked.safeParse(sent);
  if (!read.success) return refused(400, "invalid_input");
  const said = await say(read.data);
  return typeof said === "string" ? refused(409, said) : { status: 200, body: answer.parse(said) };
}

async function reply(request: IncomingMessage, route: Route | undefined, { auth, isOn }: PuzzleRoutesOptions, limiter: RateLimiter): Promise<Reply> {
  if (route === undefined) return refused(404, "not_found");
  if (!isOn()) return refused(503, "switched_off");
  const token = bearerToken(request);
  const user = token === undefined ? undefined : await auth.resolveToken(token);
  if (user === undefined) return refused(401, "unauthorized");
  return limiter.check(user.id) ? route(user.id, request) : refused(429, "rate_limited");
}

/** Every other path under `/daily/` is left to the daily tasks' handler, which claims them all: this one has to be asked before it. */
export function createPuzzleHandler(options: PuzzleRoutesOptions): ApiHandler {
  const { service, webOrigins, clock, dev } = options;
  const routes = routesOf(service);
  const limiter = new RateLimiter(REQUESTS_PER_HOUR, HOUR_MS, clock);

  return async (request, response) => {
    const path = urlOf(request).pathname;
    if (path !== PATH && !path.startsWith(`${PATH}/`)) return false;
    applyCors(request, response, webOrigins, dev);
    if (request.method === "OPTIONS") {
      response.writeHead(204);
      response.end();
      return true;
    }
    try {
      const { status, body } = await reply(request, routes.get(`${request.method} ${path}`), options, limiter);
      writeJson(response, status, body);
    } catch (error) {
      // Never the error itself: it may quote a puzzle with its solution.
      console.error(`[puzzles] route failed: ${failureKind(error)}`);
      if (!response.headersSent) writeJson(response, 500, { error: "internal_error" });
    }
    return true;
  };
}
