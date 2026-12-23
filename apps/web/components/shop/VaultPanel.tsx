"use client";

import type { DominoTile } from "@domino-poker/core";
import { vaultLevel, type StoreItem, type VaultLevel } from "@domino-poker/shared";
import { useLayoutEffect, useRef, type ReactNode } from "react";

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
export function VaultPanel({ tile, name, rank, vault, lit, next, bought, news, onFinished, ...offer }: Omit<ItemOfferProps, "kind" | "item" | "state" | "bought" | "first"> & {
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
  /** The engraving bought just now with the button here. */
  readonly bought: StoreItem | null;
  /** What sets the last purchase completed. */
  readonly news: ReactNode;
  /** The last level was bought with the button that is now gone, and the focus with it. */
  readonly onFinished: () => void;
}) {
  const text = shopTexts(offer.locale);
  const finished = next === null;
  const nameIn = (engraved: string | undefined): string => levelName(text, vaultLevel(engraved, tile));
  // With its last level bought, the button stays for as long as it says so.
  const offered = next ?? (bought === null ? null : { item: bought, state: { kind: "owned" } as const });
  const hadOffer = useRef(offered !== null);
  useLayoutEffect(() => {
    if (offered === null && hadOffer.current && document.activeElement === document.body) onFinished();
    hadOffer.current = offered !== null;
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
      {offered === null ? null : <ItemOffer {...offer} kind="vault_tier" item={offered.item} state={offered.state} bought={bought !== null} first={null} />}
      <div className="vaultNews" role="status">{news}</div>
    </>
  );
}
