"use client";

import type { DominoTile } from "@domino-poker/core";
import { engravedName, type StoreItem, type VaultLevel } from "@domino-poker/shared";
import { useLayoutEffect, useRef } from "react";

import type { ItemState } from "../../lib/store/itemState";
import { shopTexts, type ShopTexts } from "../../lib/store/texts";
import { ItemOffer, type ItemOfferProps } from "./ItemOffer";
import { VaultTile } from "./VaultTile";

/** What a level is called. The names of the engravings stay English, as those of all items do. */
export function levelName(text: ShopTexts, level: VaultLevel): string {
  return level === 0 ? text("vaultStandard") : engravedName(level);
}

/** The tile picked: as it is, as it will be with the next level, and what that costs; a finished one alone. */
export function VaultPanel({ tile, name, rank, level, lit, next, onFinished, ...offer }: Omit<ItemOfferProps, "kind" | "item" | "state" | "first"> & {
  readonly tile: DominoTile;
  /** Its two numbers. */
  readonly name: string;
  /** What the tile is in Domino Poker, if it is a trump or an ace. */
  readonly rank: string | undefined;
  readonly level: VaultLevel;
  /** It was forged just now. */
  readonly lit: boolean;
  /** The engraving to buy; null for a finished tile. */
  readonly next: { readonly item: StoreItem; readonly state: ItemState } | null;
  /** The last level was bought with the button that is now gone, and the focus with it. */
  readonly onFinished: () => void;
}) {
  const text = shopTexts(offer.locale);
  const finished = next === null;
  const wasFinished = useRef(finished);
  useLayoutEffect(() => {
    if (finished && !wasFinished.current && document.activeElement === document.body) onFinished();
    wasFinished.current = finished;
  });
  return (
    <>
      <div className="shopPreview" data-kind="vault_tier" data-finished={finished || undefined}>
        <VaultTile tile={tile} level={level} lit={lit} />
        {finished ? null : (
          <>
            <svg className="vaultArrow" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 12h15M13 6l6 6-6 6" />
            </svg>
            <VaultTile tile={tile} level={nextLevel(level)} />
          </>
        )}
      </div>
      <h3 className="shopItemName">
        {name}
        {rank === undefined ? null : <span className="vaultRank"> {rank}</span>}
      </h3>
      <p className="shopItemAbout">
        {finished ? text("vaultFinished", { level: levelName(text, level) }) : `${levelName(text, level)} → ${levelName(text, nextLevel(level))}`}
      </p>
      {finished ? null : <ItemOffer {...offer} kind="vault_tier" item={next.item} state={next.state} first={null} />}
    </>
  );
}

function nextLevel(level: VaultLevel): VaultLevel {
  return level === 0 ? 1 : level === 1 ? 2 : 3;
}
