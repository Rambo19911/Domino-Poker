import type { IncomingMessage, ServerResponse } from "node:http";

import { parsePublicKey, profileChoiceSchema } from "@domino-poker/shared";

import type { AuthService } from "../auth/AuthService.js";
import type { ApiHandler } from "../httpServer.js";
import type { ProfileService } from "../profile/ProfileService.js";
import { applyCors, bearerToken, clientIp, writeJson } from "./httpUtils.js";
import { RateLimiter } from "./rateLimiter.js";
import { readJsonBody } from "./readJsonBody.js";

/**
 * `GET /profile/<public key>`: a player's card, the same for whoever asks, signed in or not.
 * `GET` and `PUT /profile/me`: what the signed-in player shows on theirs, and every trophy they have.
 * (Behind a proxy `/profile/*` must reach this server, or both are 404.)
 */
const PREFIX = "/profile/";
const REQUESTS = 120;
const WINDOW_MS = 15 * 60 * 1000;

export interface ProfileRoutesOptions {
  readonly auth: Pick<AuthService, "resolveToken">;
  readonly profiles: ProfileService;
  readonly webOrigins: readonly string[];
  readonly clock: () => number;
  readonly dev: boolean;
  readonly trustProxy: boolean;
}

export function createProfileHandler(options: ProfileRoutesOptions): ApiHandler {
  // By address: whoever tries out keys has no account to count by.
  const readLimiter = new RateLimiter(REQUESTS, WINDOW_MS, options.clock);
  const saveLimiter = new RateLimiter(REQUESTS, WINDOW_MS, options.clock);
  const admitted = (request: IncomingMessage, response: ServerResponse, limiter: RateLimiter): boolean => {
    const allowed = limiter.check(clientIp(request, options.trustProxy));
    if (!allowed) writeJson(response, 429, { error: "rate_limited" });
    return allowed;
  };

  return async (request, response) => {
    const path = new URL(request.url ?? "/", "http://localhost").pathname;
    if (!path.startsWith(PREFIX)) {
      return false;
    }
    applyCors(request, response, options.webOrigins, options.dev);
    if (request.method === "OPTIONS") {
      response.writeHead(204);
      response.end();
      return true;
    }

    const address = path.slice(PREFIX.length);
    try {
      if (request.method === "GET") {
        if (!admitted(request, response, readLimiter)) return true;
        if (address === "me") await answerOwn(request, response, options);
        else await answerProfile(address, response, options);
      } else if (request.method === "PUT" && address === "me") {
        if (admitted(request, response, saveLimiter)) await answerSave(request, response, options);
      } else {
        writeJson(response, 404, { error: "not_found" });
      }
    } catch (error) {
      console.error("[profile] route error:", error);
      if (!response.headersSent) {
        writeJson(response, 500, { error: "internal_error" });
      }
    }
    return true;
  };
}

/** Whatever is not the key of an account gets one and the same answer: nobody learns why. */
async function answerProfile(address: string, response: ServerResponse, options: ProfileRoutesOptions): Promise<void> {
  const key = parsePublicKey(address);
  const profile = key === null ? undefined : await options.profiles.publicProfile(key);
  if (profile === undefined) {
    writeJson(response, 404, { error: "not_found" });
    return;
  }
  writeJson(response, 200, profile);
}

/** The account that is signed in: nothing else in a request can name one. */
async function signedIn(request: IncomingMessage, options: ProfileRoutesOptions): Promise<string | undefined> {
  const token = bearerToken(request);
  return token === undefined ? undefined : (await options.auth.resolveToken(token))?.id;
}

async function answerOwn(request: IncomingMessage, response: ServerResponse, options: ProfileRoutesOptions): Promise<void> {
  const userId = await signedIn(request, options);
  const own = userId === undefined ? undefined : await options.profiles.ownProfile(userId);
  if (own === undefined) {
    writeJson(response, 401, { error: "unauthorized" });
    return;
  }
  writeJson(response, 200, own);
}

async function answerSave(request: IncomingMessage, response: ServerResponse, options: ProfileRoutesOptions): Promise<void> {
  const userId = await signedIn(request, options);
  if (userId === undefined) {
    writeJson(response, 401, { error: "unauthorized" });
    return;
  }
  const body = await readJsonBody(request);
  if (!body.ok) {
    writeJson(response, body.status, { error: body.status === 413 ? "too_large" : "invalid_input" });
    return;
  }
  const choice = profileChoiceSchema.safeParse(body.value);
  if (!choice.success) {
    writeJson(response, 400, { error: "invalid_input" });
    return;
  }
  const saved = await options.profiles.save(userId, choice.data);
  if (saved === undefined) {
    writeJson(response, 400, { error: "not_earned" });
    return;
  }
  writeJson(response, 200, saved);
}
