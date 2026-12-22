"use client";

import type { DominoTile } from "@domino-poker/core";
import { vaultLevel, type StoreItem, type VaultLevel } from "@domino-poker/shared";
import { useLayoutEffect, useRef } from "react";

import type { ItemState } from "../../lib/store/itemState";
import { shopTexts, type ShopTexts } from "../../lib/store/texts";
import { ItemOffer, type ItemOfferProps } from "./ItemOffer";
import { VaultTile } from "./VaultTile";

const LEVEL_NAMES = ["vaultStandard", "vaultSilver", "vaultGold", "vaultRelic"] as const;

/** What a level is called in the player's language; the name of its item stays English, as those of all items do. */
export function levelName(text: ShopTexts, level: VaultLevel): string {
  return text(LEVEL_NAMES[level]);
}

/** The tile picked: as it is, as it will be with the next level, and what that costs; a finished one alone. */
export function VaultPanel({ tile, name, rank, vault, lit, next, onFinished, ...offer }: Omit<ItemOfferProps, "kind" | "item" | "state" | "first"> & {
  readonly tile: DominoTile;
  /** Its two numbers. */
  readonly name: string;
  /** What the tile is in Domino Poker, if it is a trump or an ace. */
  readonly rank: string | undefined;
  /** What is engraved (`vaultString`). */
  readonly vault: string | undefined;
  /** It was forged just now. */
  readonly lit: boolean;
  /** The engraving to buy, and the vault with it; null for a finished tile. */
  readonly next: { readonly item: StoreItem; readonly state: ItemState; readonly vault: string | undefined } | null;
  /** The last level was bought with the button that is now gone, and the focus with it. */
  readonly onFinished: () => void;
}) {
  const text = shopTexts(offer.locale);
  const finished = next === null;
  const nameIn = (engraved: string | undefined): string => levelName(text, vaultLevel(engraved, tile));
  const wasFinished = useRef(finished);
  useLayoutEffect(() => {
    if (finished && !wasFinished.current && document.activeElement === document.body) onFinished();
    wasFinished.current = finished;
  });
  return (
    <>
      <div className="shopPreview" data-kind="vault_tier" data-finished={finished || undefined}>
        <VaultTile tile={tile} vault={vault} lit={lit} />
        {finished ? null : (
          <>
            <svg className="vaultArrow" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 12h15M13 6l6 6-6 6" />
            </svg>
            <VaultTile tile={tile} vault={next.vault} />
          </>
        )}
      </div>
      <h3 className="shopItemName">
        {name}
        {rank === undefined ? null : <span className="vaultRank"> {rank}</span>}
      </h3>
      <p className="shopItemAbout">
        {finished ? text("vaultFinished", { level: nameIn(vault) }) : `${nameIn(vault)} → ${nameIn(next.vault)}`}
      </p>
      {finished ? null : <ItemOffer {...offer} kind="vault_tier" item={next.item} state={next.state} first={null} />}
    </>
  );
}
