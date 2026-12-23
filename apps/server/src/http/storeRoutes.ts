import type { IncomingMessage, ServerResponse } from "node:http";

import { seasonAt } from "@domino-poker/shared";
import { z } from "zod";

import type { AuthService } from "../auth/AuthService.js";
import type { LoadoutService } from "../store/LoadoutService.js";
import type { PurchaseResult, StoreService } from "../store/StoreService.js";
import { applyCors, bearerToken, writeJson } from "./httpUtils.js";
import { readJsonBody } from "./readJsonBody.js";
import { RateLimiter } from "./rateLimiter.js";

/**
 * Veikala HTTP maršruti (Fāze 4): `POST /store/buy` (nopērk preci par monētām) un
 * `GET /store/owned` (piederošo preču saraksts un sezona, kuras preces pārdod), `GET`/`PUT /store/loadout` (ko spēlētājs valkā). Auth obligāts (anonīmie nepērk).
 * Serveris ir autoritatīvs: cena no kataloga, debets+īpašums atomiski (`StoreService`).
 * (Prod: vajag Caddy `reverse_proxy /store`, citādi 404.)
 */
const buySchema = z.object({ itemId: z.string().min(1).max(64) });
/** Only the envelope: `LoadoutService` judges what is in it. */
const loadoutSchema = z.object({ loadout: z.unknown() });

export type StoreHandler = (
  request: IncomingMessage,
  response: ServerResponse
) => Promise<boolean>;

export interface StoreRoutesOptions {
  readonly auth: AuthService;
  readonly store: StoreService;
  readonly loadouts: LoadoutService;
  readonly webOrigins: readonly string[];
  readonly clock: () => number;
  readonly dev: boolean;
}

export function createStoreHandler(options: StoreRoutesOptions): StoreHandler {
  // Limits uz lietotāju (anti-spam). Pirkumu limits ir augsts, jo daudzlīmeņu preci pērk pa vienam līmenim.
  const buyLimiter = new RateLimiter(200, 60 * 60 * 1000, options.clock);
  const ownedLimiter = new RateLimiter(120, 60 * 60 * 1000, options.clock);
  const loadoutLimiter = new RateLimiter(120, 60 * 60 * 1000, options.clock);
  const saveLoadoutLimiter = new RateLimiter(120, 60 * 60 * 1000, options.clock);

  return async (request, response) => {
    const path = new URL(request.url ?? "/", "http://localhost").pathname;
    if (!path.startsWith("/store/")) {
      return false;
    }
    applyCors(request, response, options.webOrigins, options.dev);

    if (request.method === "OPTIONS") {
      response.writeHead(204);
      response.end();
      return true;
    }

    try {
      if (request.method === "GET" && path === "/store/owned") {
        await handleOwned(request, response, options, ownedLimiter);
      } else if (request.method === "POST" && path === "/store/buy") {
        await handleBuy(request, response, options, buyLimiter);
      } else if (request.method === "GET" && path === "/store/loadout") {
        await handleLoadout(request, response, options, loadoutLimiter);
      } else if (request.method === "PUT" && path === "/store/loadout") {
        await handleSaveLoadout(request, response, options, saveLoadoutLimiter);
      } else {
        writeJson(response, 404, { error: "not_found" });
      }
    } catch (error) {
      console.error("[store] route error:", error);
      if (!response.headersSent) {
        writeJson(response, 500, { error: "internal_error" });
      }
    }
    return true;
  };
}

/** The signed-in player's id, or `undefined` once the request has been refused. */
async function admit(
  request: IncomingMessage,
  response: ServerResponse,
  options: StoreRoutesOptions,
  limiter: RateLimiter
): Promise<string | undefined> {
  const token = bearerToken(request);
  const user = token ? await options.auth.resolveToken(token) : undefined;
  if (!user) {
    writeJson(response, 401, { error: "unauthorized" });
    return undefined;
  }
  if (!limiter.check(user.id)) {
    writeJson(response, 429, { error: "rate_limited" });
    return undefined;
  }
  return user.id;
}

async function handleLoadout(
  request: IncomingMessage,
  response: ServerResponse,
  options: StoreRoutesOptions,
  limiter: RateLimiter
): Promise<void> {
  const userId = await admit(request, response, options, limiter);
  if (userId === undefined) return;
  writeJson(response, 200, await options.loadouts.view(userId));
}

async function handleSaveLoadout(
  request: IncomingMessage,
  response: ServerResponse,
  options: StoreRoutesOptions,
  limiter: RateLimiter
): Promise<void> {
  const userId = await admit(request, response, options, limiter);
  if (userId === undefined) return;
  const body = await readJsonBody(request);
  if (!body.ok) {
    writeJson(response, body.status, { error: body.status === 413 ? "too_large" : "invalid_input" });
    return;
  }
  const result = await options.loadouts.save(userId, loadoutSchema.safeParse(body.value).data?.loadout);
  if (!result.ok) {
    writeJson(response, 400, { error: result.error });
    return;
  }
  writeJson(response, 200, result.view);
}

async function handleOwned(
  request: IncomingMessage,
  response: ServerResponse,
  options: StoreRoutesOptions,
  limiter: RateLimiter
): Promise<void> {
  const userId = await admit(request, response, options, limiter);
  if (userId === undefined) return;
  const owned = await options.store.listOwned(userId);
  const now = options.clock();
  const season = seasonAt(now);
  // With its own time, so that a computer whose clock is wrong still counts the days right.
  writeJson(response, 200, { owned, season: season.id, seasonEndsAt: season.endsAt, serverNow: now });
}

async function handleBuy(
  request: IncomingMessage,
  response: ServerResponse,
  options: StoreRoutesOptions,
  limiter: RateLimiter
): Promise<void> {
  const userId = await admit(request, response, options, limiter);
  if (userId === undefined) return;
  const body = await readJsonBody(request);
  if (!body.ok) {
    writeJson(response, body.status, { error: body.status === 413 ? "too_large" : "invalid_input" });
    return;
  }
  const parsed = buySchema.safeParse(body.value);
  if (!parsed.success) {
    writeJson(response, 400, { error: "invalid_input" });
    return;
  }

  const result = await options.store.purchase(userId, parsed.data.itemId, options.clock());
  if (!result.ok) {
    writeRefusal(response, result);
    return;
  }
  writeJson(response, 200, {
    owned: true,
    alreadyOwned: result.alreadyOwned,
    balance: result.balance
  });
}

function writeRefusal(response: ServerResponse, refusal: Extract<PurchaseResult, { ok: false }>): void {
  switch (refusal.reason) {
    case "unknown_item":
      writeJson(response, 400, { error: "unknown_item" });
      return;
    case "insufficient":
      // Nepietiek monētu → 402 + pašreizējā bilance (UI parāda trūkstošo).
      writeJson(response, 402, { error: "insufficient_coins", balance: refusal.balance });
      return;
    case "retired":
      writeJson(response, 409, { error: "retired" });
      return;
    case "off_season":
      writeJson(response, 409, { error: "off_season", season: refusal.season });
      return;
    case "locked":
      writeJson(response, 409, { error: "locked", requires: refusal.requires });
      return;
  }
}
