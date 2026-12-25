import type { LoadoutChoice, PublicLoadout, SeasonId } from "@domino-poker/shared";

import { jsonInit, requestJson, type AuthResult } from "../auth/authApi";

/**
 * Klienta puses veikala HTTP API (pret servera `/store/*`). Atkārtoti lieto auth
 * `requestJson`/`jsonInit` (viena HTTP bāze + Bearer tokens). Anonīmie nepērk (serveris
 * atgriež 401). Cena nāk no servera kataloga; klients tikai parāda.
 */

/** Veiksmīga pirkuma atbilde (`POST /store/buy` un `/store/buy-set`). */
export interface BuyResult {
  readonly owned: true;
  /** `true`, ja prece JAU piederēja (idempotents, bez dubulta debeta). */
  readonly alreadyOwned: boolean;
  /** Jaunā bilance pēc debeta. */
  readonly balance: number;
}

export interface OwnedAnswer {
  readonly owned: string[];
  /** The season whose goods are sold, when it ends and what time the server has. A server from before the seasons says none of it. */
  readonly season?: SeasonId;
  readonly seasonEndsAt?: number;
  readonly serverNow?: number;
}

/** Piederošo preču itemId saraksts (auth). */
export function apiFetchOwned(token: string): Promise<AuthResult<OwnedAnswer>> {
  return requestJson<OwnedAnswer>("/store/owned", jsonInit("GET", undefined, token));
}

/** Nopērk preci par monētām (auth). 402 → `insufficient_coins`; 400 → `unknown_item`. */
export function apiBuyItem(token: string, itemId: string): Promise<AuthResult<BuyResult>> {
  return requestJson<BuyResult>("/store/buy", jsonInit("POST", { itemId }, token));
}

/** Buys all that is missing of a season's collection. `price`: the one on the button; 409 `changed` when it costs something else by now, and then nothing is taken. */
export function apiBuySet(token: string, season: SeasonId, price: number): Promise<AuthResult<BuyResult>> {
  return requestJson<BuyResult>("/store/buy-set", jsonInit("POST", { season, price }, token));
}

/** What the player wears (`/store/loadout`). */
export interface LoadoutView {
  /** The player's own choice; an empty place has the standard look. */
  readonly loadout: LoadoutChoice;
  /** What the others see of it, with the vault. */
  readonly public: PublicLoadout;
  /** Whether the player has ever chosen: an empty choice is the standard look on purpose. */
  readonly saved: boolean;
}

export function apiFetchLoadout(token: string): Promise<AuthResult<LoadoutView>> {
  return requestJson<LoadoutView>("/store/loadout", jsonInit("GET", undefined, token));
}

/** Replaces the whole choice. 400 when one place of it is not allowed: then nothing changes. */
export function apiSaveLoadout(token: string, loadout: LoadoutChoice): Promise<AuthResult<LoadoutView>> {
  return requestJson<LoadoutView>("/store/loadout", jsonInit("PUT", { loadout }, token));
}
