import type { IncomingMessage } from "node:http";

import type { z } from "zod";

import type { AuthService, SelfUser } from "../auth/AuthService.js";
import { failureKind } from "../cup/failureKind.js";
import type { ApiHandler } from "../httpServer.js";
import { applyCors, bearerToken, writeJson } from "./httpUtils.js";
import type { RateLimiter } from "./rateLimiter.js";
import { readJsonBody } from "./readJsonBody.js";

/** What the routes of an account have in common; what each of them answers stands in its own file. */

export type Answer = readonly [status: number, body: object];
export const ok = (body: object): Answer => [200, body];
export const refused = (status: number, error: string): Answer => [status, { error }];

export interface Asked {
  readonly request: IncomingMessage;
  readonly url: URL;
}

export interface FrameOptions {
  /** How the log names these routes. */
  readonly name: string;
  /** The paths that are theirs, whether there is something or not. */
  readonly owns: RegExp;
  readonly webOrigins: readonly string[];
  readonly dev: boolean;
}

/** Every path of its own is answered by `answer`, and no failure says more than its kind. */
export function framed({ name, owns, webOrigins, dev }: FrameOptions, answer: (asked: Asked) => Promise<Answer>): ApiHandler {
  return async (request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    if (!owns.test(url.pathname)) return false;
    applyCors(request, response, webOrigins, dev);
    if (request.method === "OPTIONS") {
      response.writeHead(204);
      response.end();
      return true;
    }
    try {
      const [status, body] = await answer({ request, url });
      writeJson(response, status, body);
    } catch (error) {
      // Never the error itself: a database error quotes the row, and the row has accounts' ids and what players wrote.
      console.error(`[${name}] route failed: ${failureKind(error)}`);
      if (!response.headersSent) writeJson(response, 500, { error: "internal_error" });
    }
    return true;
  };
}

/** Counts by the account. */
export type Limiter = Pick<RateLimiter, "check">;
/** Translating has no limit but the characters of the whole game. */
export const NO_LIMIT: Limiter = { check: () => true };

export interface AccountRoute {
  /** Each of them has to agree; those after the one that does not are not asked. */
  readonly limits: readonly Limiter[];
  readonly run: (me: SelfUser, asked: Asked) => Promise<Answer>;
}
/** By method and path. */
export type AccountRoutes = ReadonlyMap<string, AccountRoute>;

export interface AccountOptions {
  readonly auth: Pick<AuthService, "resolveToken">;
  /** The switch of these routes, if they have one. */
  readonly isOn?: () => boolean;
}

/** Who asks, by the token; `undefined` is a guest. */
export async function accountOf(request: IncomingMessage, auth: AccountOptions["auth"]): Promise<SelfUser | undefined> {
  const token = bearerToken(request);
  return token === undefined ? undefined : auth.resolveToken(token);
}

/** What `route` answers to the account that asks. */
export async function forAccount(asked: Asked, route: AccountRoute | undefined, { auth, isOn = () => true }: AccountOptions): Promise<Answer> {
  if (route === undefined) return refused(404, "not_found");
  if (!isOn()) return refused(503, "switched_off");
  const me = await accountOf(asked.request, auth);
  if (me === undefined) return refused(401, "unauthorized");
  return route.limits.every((limiter) => limiter.check(me.id)) ? route.run(me, asked) : refused(429, "rate_limited");
}

export const routeOf = (routes: AccountRoutes, { request, url }: Asked): AccountRoute | undefined => routes.get(`${request.method} ${url.pathname}`);

/** For routes that are there for accounts alone, each at a path of its own. */
export const accountRoutes = (options: FrameOptions & AccountOptions, routes: AccountRoutes): ApiHandler => framed(options, (asked) => forAccount(asked, routeOf(routes, asked), options));

/** `answer` to what `schema` accepts. */
export async function accepted<Sent>(schema: z.ZodType<Sent>, sent: unknown, answer: (sent: Sent) => Promise<Answer>): Promise<Answer> {
  const read = schema.safeParse(sent);
  return read.success ? answer(read.data) : refused(400, "invalid_input");
}

/** A route with a body that `schema` accepts. */
export function posted<Body>(limiter: Limiter, schema: z.ZodType<Body>, answer: (me: string, body: Body) => Promise<Answer>): AccountRoute {
  const run: AccountRoute["run"] = async (me, { request }) => {
    const read = await readJsonBody(request);
    return accepted(schema, read.ok ? read.value : undefined, (body) => answer(me.id, body));
  };
  return { limits: [limiter], run };
}
