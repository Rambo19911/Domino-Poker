import type { IncomingMessage, ServerResponse } from "node:http";

import { cup, type CupDonationErrorCode, type CupErrorCode } from "@domino-poker/shared";
import { z } from "zod";

import type { AuthService } from "../auth/AuthService.js";
import { applyCors, bearerToken, clientIp, writeJson } from "../http/httpUtils.js";
import { RateLimiter } from "../http/rateLimiter.js";
import { readJsonBody } from "../http/readJsonBody.js";
import type { Clock } from "../timers/TurnTimerScheduler.js";
import type { CupCommandResult, CupService } from "./CupService.js";
import { failureKind } from "./failureKind.js";

/**
 * Weekly Cup HTTP routes. Mounted only with `CUP_MODE=on`.
 *
 *   GET  /cup/current    the current cup; with a bearer token also `me`
 *   GET  /cup/patrons    everyone who gave to the current cup; the view above tells the first of them
 *   POST /cup/register   { cupId }   takes the entry fee, once
 *   POST /cup/withdraw   { cupId }   returns it, until check-in opens
 *   POST /cup/check-in   { cupId }   confirms the place, inside the window
 *   POST /cup/donate     { cupId, amount, donationId }   gives coins to the prize money, once per `donationId`, until the cup starts
 *
 * A command names the cup it is for, so a tap that arrives after the cup has
 * changed cannot act on another one. Every command answers with the same view
 * as `GET /cup/current`, so the client redraws from one shape.
 *
 * The server sends codes, never sentences: transport errors in the style of the
 * other routes (`unauthorized`, `rate_limited`, `invalid_input`, `too_large`,
 * `not_found`, `internal_error`), refusals of the cup as `CUP_*` from
 * `@domino-poker/shared`.
 */
const commandSchema = z.strictObject({ cupId: z.string().min(1).max(64) });
/** The id is the client's own, kept while it asks again: one id is one donation, in whatever case it is written. */
const donateSchema = commandSchema.extend({
  amount: z.custom<cup.DonationAmount>((value) => (cup.DONATION_CHOICES as readonly unknown[]).includes(value)),
  donationId: z.uuid().toLowerCase()
});

const HOUR_MS = 60 * 60 * 1000;
/** A lobby that asks every few seconds stays far below this; a loop gone wrong does not. */
const DEFAULT_LIMITS = { views: 1_200, commands: 60 } as const;

/** Too few coins is "payment required", like the shop; every other refusal is a conflict with the cup's state. */
const REFUSAL_STATUS: Partial<Record<CupErrorCode | CupDonationErrorCode, number>> = { CUP_INSUFFICIENT_COINS: 402 };

export type CupHandler = (request: IncomingMessage, response: ServerResponse) => Promise<boolean>;

export interface CupRoutesOptions {
  readonly auth: Pick<AuthService, "resolveToken">;
  readonly service: Pick<CupService, "current" | "register" | "withdraw" | "checkIn" | "donate" | "patrons">;
  readonly webOrigins: readonly string[];
  readonly clock: Clock;
  readonly dev: boolean;
  readonly trustProxy: boolean;
  /** Requests per hour: views per account or address, commands per account. */
  readonly limits?: { readonly views: number; readonly commands: number };
}

type Answer = CupCommandResult | { readonly ok: false; readonly code: CupDonationErrorCode };
/** One command with the body it takes; `undefined`: the body is not that. */
type Command = (userId: string, body: unknown) => Promise<Answer | undefined>;

/** What a GET shows: to an account with its id, to a guest without. */
type View = (userId: string | undefined) => Promise<unknown>;

/** `run` with a body that `schema` accepts. */
function commandOf<Body>(schema: z.ZodType<Body>, run: (userId: string, body: Body) => Promise<Answer>): Command {
  return async (userId, body) => {
    const parsed = schema.safeParse(body);
    return parsed.success ? run(userId, parsed.data) : undefined;
  };
}

/** Who is asking: nobody, an account, or someone whose token is not valid. */
type Caller = { readonly kind: "anonymous" } | { readonly kind: "account"; readonly userId: string } | { readonly kind: "invalid" };

export function createCupHandler(options: CupRoutesOptions): CupHandler {
  const limits = options.limits ?? DEFAULT_LIMITS;
  const viewLimiter = new RateLimiter(limits.views, HOUR_MS, options.clock);
  const commandLimiter = new RateLimiter(limits.commands, HOUR_MS, options.clock);
  const { service } = options;
  const views = new Map<string, View>([
    ["/cup/current", (userId) => service.current(userId)],
    ["/cup/patrons", () => service.patrons()]
  ]);
  const commands = new Map<string, Command>([
    ["/cup/register", commandOf(commandSchema, (userId, { cupId }) => service.register(userId, cupId))],
    ["/cup/withdraw", commandOf(commandSchema, (userId, { cupId }) => service.withdraw(userId, cupId))],
    ["/cup/check-in", commandOf(commandSchema, (userId, { cupId }) => service.checkIn(userId, cupId))],
    [
      "/cup/donate",
      commandOf(donateSchema, async (userId, gift) => {
        const given = await service.donate({ userId, ...gift });
        return given.ok ? { ok: true, view: await service.current(userId) } : { ok: false, code: cup.DONATION_REFUSALS[given.reason] };
      })
    ]
  ]);

  return async (request, response) => {
    const path = new URL(request.url ?? "/", "http://localhost").pathname;
    if (!path.startsWith("/cup/")) {
      return false;
    }
    applyCors(request, response, options.webOrigins, options.dev);
    if (request.method === "OPTIONS") {
      response.writeHead(204);
      response.end();
      return true;
    }
    const view = request.method === "GET" ? views.get(path) : undefined;
    const command = request.method === "POST" ? commands.get(path) : undefined;
    try {
      if (view !== undefined) {
        await handleView(request, response, options, viewLimiter, view);
      } else if (command !== undefined) {
        await handleCommand(request, response, options, commandLimiter, command);
      } else {
        writeJson(response, 404, { error: "not_found" });
      }
    } catch (error) {
      // Never the error itself: a database error quotes the row, and a cup row holds the seed.
      console.error(`[cup] route failed: ${failureKind(error)}`);
      if (!response.headersSent) {
        writeJson(response, 500, { error: "internal_error" });
      }
    }
    return true;
  };
}

async function handleView(
  request: IncomingMessage,
  response: ServerResponse,
  options: CupRoutesOptions,
  limiter: RateLimiter,
  view: View
): Promise<void> {
  const caller = await callerOf(request, options);
  if (caller.kind === "invalid") {
    writeJson(response, 401, { error: "unauthorized" });
    return;
  }
  const key = caller.kind === "account" ? caller.userId : clientIp(request, options.trustProxy);
  if (!limiter.check(key)) {
    writeJson(response, 429, { error: "rate_limited" });
    return;
  }
  writeJson(response, 200, await view(caller.kind === "account" ? caller.userId : undefined));
}

async function handleCommand(
  request: IncomingMessage,
  response: ServerResponse,
  options: CupRoutesOptions,
  limiter: RateLimiter,
  command: Command
): Promise<void> {
  const caller = await callerOf(request, options);
  if (caller.kind !== "account") {
    writeJson(response, 401, { error: "unauthorized" });
    return;
  }
  if (!limiter.check(caller.userId)) {
    writeJson(response, 429, { error: "rate_limited" });
    return;
  }
  const body = await readJsonBody(request);
  if (!body.ok) {
    writeJson(response, body.status, { error: body.status === 413 ? "too_large" : "invalid_input" });
    return;
  }
  const result = await command(caller.userId, body.value);
  if (result === undefined) {
    writeJson(response, 400, { error: "invalid_input" });
  } else if (result.ok) {
    writeJson(response, 200, result.view);
  } else {
    writeJson(response, REFUSAL_STATUS[result.code] ?? 409, { error: result.code });
  }
}

async function callerOf(request: IncomingMessage, options: CupRoutesOptions): Promise<Caller> {
  const token = bearerToken(request);
  if (token === undefined) {
    return { kind: "anonymous" };
  }
  const user = await options.auth.resolveToken(token);
  return user === undefined ? { kind: "invalid" } : { kind: "account", userId: user.id };
}
