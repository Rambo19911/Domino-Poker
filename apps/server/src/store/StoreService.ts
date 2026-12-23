import { getStoreItem, ownedWithGrants, STORE_CATALOG, type SeasonId, type StoreItem } from "@domino-poker/shared";

import type { PatronStore } from "../storage/PatronStore.js";
import { PURCHASE_REASON, type WalletService } from "../wallet/WalletService.js";
import { ownedBy } from "./ownedBy.js";

/**
 * Veikala aplikācijas slānis (Fāze 4) — validē preci pret katalogu un orķestrē pirkumu
 * caur `WalletService`. Serveris ir autoritatīvs: cena nāk no KATALOGA (ne no klienta),
 * un īpašumtiesības tiek atvasinātas no `coin_ledger` (reason atkarīgs no preces veida).
 * Pirkums ir atomisks + idempotents (debets UN īpašums vienā ledger rindā).
 */

export type PurchaseResult =
  | { readonly ok: true; readonly alreadyOwned: boolean; readonly balance: number }
  | { readonly ok: false; readonly reason: "unknown_item" }
  | { readonly ok: false; readonly reason: "retired" }
  | { readonly ok: false; readonly reason: "off_season"; readonly season: SeasonId }
  /** `requires`: id of the item the player must own first. */
  | { readonly ok: false; readonly reason: "locked"; readonly requires: string }
  | { readonly ok: false; readonly reason: "insufficient"; readonly balance: number };

export interface StoreServiceOptions {
  readonly catalog?: readonly StoreItem[];
  /** Whether seasonal goods of `season` are on sale at `now` (ms). Every season is closed by default. */
  readonly isSeasonOpen?: (season: SeasonId, now: number) => boolean;
  /** Who gave to a cup; without it nobody did. */
  readonly patrons?: PatronStore | undefined;
  /** Told after every paid purchase, before the buyer gets the answer. */
  readonly onPurchase?: (userId: string) => void;
}

export class StoreService {
  private readonly wallet: WalletService;
  private readonly catalog: readonly StoreItem[];
  private readonly isSeasonOpen: (season: SeasonId, now: number) => boolean;
  private readonly patrons: PatronStore | undefined;
  private readonly onPurchase: (userId: string) => void;

  constructor(wallet: WalletService, options: StoreServiceOptions = {}) {
    this.wallet = wallet;
    this.catalog = options.catalog ?? STORE_CATALOG;
    this.isSeasonOpen = options.isSeasonOpen ?? (() => false);
    this.patrons = options.patrons;
    this.onPurchase = options.onPurchase ?? (() => undefined);
  }

  /**
   * Pērk preci `itemId` autentificētam lietotājam. Nezināma vai slēpta prece →
   * `unknown_item` (klients nevar iztēloties cenu vai preci). Cena no kataloga. Atkārtots pirkums = `alreadyOwned`
   * (bez dubulta debeta), arī ja prece vairs netiek pārdota. Izņemta, ārpus sezonas vai
   * bez vajadzīgās iepriekšējās preces → atteikums pirms debeta. `now` = servera laiks (ms). Nepietiek monētu → `insufficient` + pašreizējā bilance.
   */
  async purchase(userId: string, itemId: string, now: number): Promise<PurchaseResult> {
    const item = getStoreItem(itemId, this.catalog);
    if (!item || item.hidden) {
      return { ok: false, reason: "unknown_item" };
    }
    const owned = ownedWithGrants(await this.wallet.listOwnedItems(userId));
    if (owned.includes(itemId)) {
      return { ok: true, alreadyOwned: true, balance: await this.wallet.getBalance(userId) };
    }
    if (item.retired) {
      return { ok: false, reason: "retired" };
    }
    if (item.season && !this.isSeasonOpen(item.season, now)) {
      return { ok: false, reason: "off_season", season: item.season };
    }
    if (item.requires && !owned.includes(item.requires)) {
      return { ok: false, reason: "locked", requires: item.requires };
    }
    // Two requests at once can both get here: the ledger row still charges only one of them.
    const result = await this.wallet.purchaseItem(userId, itemId, item.price, PURCHASE_REASON[item.kind]);
    if (!result.ok) {
      return { ok: false, reason: "insufficient", balance: await this.wallet.getBalance(userId) };
    }
    this.onPurchase(userId);
    return { ok: true, alreadyOwned: !result.applied, balance: result.balance };
  }

  /** What the player bought (from the ledger) and the rewards they have earned; what else comes with an item, `ownedWithGrants` tells. */
  async listOwned(userId: string): Promise<readonly string[]> {
    return ownedBy(this.wallet, this.patrons, userId);
  }
}
