import type { IncomingMessage, ServerResponse } from "node:http";

import { SEASON_SETS, seasonAt, type SeasonId } from "@domino-poker/shared";
import { z } from "zod";

import type { AuthService } from "../auth/AuthService.js";
import type { LoadoutService } from "../store/LoadoutService.js";
import type { PurchaseResult, SetPurchaseResult, StoreService } from "../store/StoreService.js";
import { applyCors, bearerToken, writeJson } from "./httpUtils.js";
import { readJsonBody } from "./readJsonBody.js";
import { RateLimiter } from "./rateLimiter.js";

/**
 * Veikala HTTP maršruti (Fāze 4): `POST /store/buy` (nopērk preci par monētām) un
 * `GET /store/owned` (piederošo preču saraksts un sezona, kuras preces pārdod), `GET`/`PUT /store/loadout` (ko spēlētājs valkā). Auth obligāts (anonīmie nepērk).
 * Serveris ir autoritatīvs: cena no kataloga, debets+īpašums atomiski (`StoreService`).
 * `POST /store/buy-set` sells what is missing of a season's collection, all of it at once.
 * (Prod: vajag Caddy `reverse_proxy /store`, citādi 404.)
 */
const buySchema = z.object({ itemId: z.string().min(1).max(64) });
/** `price` is the one on the button: nothing is sold for another. */
const buySetSchema = z.object({ season: z.enum(Object.keys(SEASON_SETS) as SeasonId[]), price: z.number().int() });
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

  const routes = new Map<string, (request: IncomingMessage, response: ServerResponse) => Promise<void>>([
    ["GET /store/owned", (request, response) => handleOwned(request, response, options, ownedLimiter)],
    ["POST /store/buy", (request, response) => handleBuy(request, response, options, buyLimiter)],
    ["POST /store/buy-set", (request, response) => handleBuySet(request, response, options, buyLimiter)],
    ["GET /store/loadout", (request, response) => handleLoadout(request, response, options, loadoutLimiter)],
    ["PUT /store/loadout", (request, response) => handleSaveLoadout(request, response, options, saveLoadoutLimiter)]
  ]);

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
      const route = routes.get(`${request.method} ${path}`);
      if (route) {
        await route(request, response);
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
  const wanted = await readOrder(request, response, buySchema);
  if (wanted === undefined) return;
  writeSale(response, await options.store.purchase(userId, wanted.itemId, options.clock()));
}

async function handleBuySet(
  request: IncomingMessage,
  response: ServerResponse,
  options: StoreRoutesOptions,
  limiter: RateLimiter
): Promise<void> {
  const userId = await admit(request, response, options, limiter);
  if (userId === undefined) return;
  const wanted = await readOrder(request, response, buySetSchema);
  if (wanted === undefined) return;
  writeSale(response, await options.store.purchaseSet(userId, wanted.season, wanted.price, options.clock()));
}

/** What is to be bought, or `undefined` once the request has been refused. */
async function readOrder<Order>(request: IncomingMessage, response: ServerResponse, schema: z.ZodType<Order>): Promise<Order | undefined> {
  const body = await readJsonBody(request);
  if (!body.ok) {
    writeJson(response, body.status, { error: body.status === 413 ? "too_large" : "invalid_input" });
    return undefined;
  }
  const parsed = schema.safeParse(body.value);
  if (!parsed.success) {
    writeJson(response, 400, { error: "invalid_input" });
    return undefined;
  }
  return parsed.data;
}

function writeSale(response: ServerResponse, result: PurchaseResult | SetPurchaseResult): void {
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

function writeRefusal(response: ServerResponse, refusal: Extract<PurchaseResult | SetPurchaseResult, { ok: false }>): void {
  switch (refusal.reason) {
    case "unknown_item":
      writeJson(response, 400, { error: "unknown_item" });
      return;
    case "insufficient":
      // Nepietiek monētu → 402 + pašreizējā bilance (UI parāda trūkstošo).
      writeJson(response, 402, { error: "insufficient_coins", balance: refusal.balance });
      return;
    case "retired":
    case "changed":
      writeJson(response, 409, { error: refusal.reason });
      return;
    case "off_season":
      writeJson(response, 409, { error: "off_season", season: refusal.season });
      return;
    case "locked":
      writeJson(response, 409, { error: "locked", requires: refusal.requires });
      return;
  }
}
