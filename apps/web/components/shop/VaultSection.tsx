"use client";

import { isAce, isTrump, tileKey, type DominoTile } from "@domino-poker/core";
import { nextEngraving, vaultLevel, vaultString, type VaultLevel, type VaultSet } from "@domino-poker/shared";
import { useRef, useState } from "react";

import { itemState } from "../../lib/store/itemState";
import { shopTexts } from "../../lib/store/texts";
import { setsCompleted } from "../../lib/store/vaultSets";
import { ShopBody } from "./ShopBody";
import type { SectionPlace, SectionProps } from "./ShopSection";
import { VaultNews } from "./VaultNews";
import { levelName, VaultPanel } from "./VaultPanel";
import { VaultProgress } from "./VaultProgress";
import { VAULT_TILES, VaultPyramid } from "./VaultPyramid";

/**
 * The vault: all 28 tiles as the player owns them, how much of it is done, and the
 * tile picked with its next level. Each level is an item of the catalogue; the one
 * to buy follows from the tile.
 */
export function VaultSection({ ref, labels: t, locale, shopper, status, buying, bought, problem, actions, phone, pickedId, onPick, onPutAway, onPickItem }: SectionProps & SectionPlace) {
  const text = shopTexts(locale);
  const owned = shopper.owned ?? [];
  const vault = vaultString(owned);
  // Both as they were when the screen was opened: a tile that is finished stays the one shown.
  const [before] = useState(vault);
  const [start] = useState(() => tileKey(VAULT_TILES.find((tile) => vaultLevel(vault, tile) < 3) ?? VAULT_TILES[0]!));
  const [highlighted, setHighlighted] = useState<VaultSet | null>(null);
  /** What the player had when they last did something here: a set completed since is still news. */
  const [known, setKnown] = useState(owned);
  const pyramid = useRef<HTMLDivElement>(null);

  const picked = pickedId ?? (phone ? undefined : start);
  const shown = VAULT_TILES.find((tile) => tileKey(tile) === picked);

  return (
    <ShopBody ref={ref} labels={t} phone={phone} shelf={status === "loading" ? undefined : "store.vault_tier"} panel={shown === undefined ? null : panelOf(shown)} onPutAway={onPutAway}>
      <div className="vault">
        <VaultProgress locale={locale} owned={owned} highlighted={highlighted} onHighlight={setHighlighted} />
        <VaultPyramid
          ref={pyramid}
          label={text("sectionVault")}
          vault={status === "loading" ? null : vault}
          before={before}
          nameOf={(tile) => [tileKey(tile), rankOf(tile), levelName(text, vaultLevel(vault, tile))].filter((word) => word !== undefined).join(", ")}
          picked={picked}
          start={start}
          highlighted={highlighted}
          onPick={(key) => {
            setKnown(owned);
            onPick(key);
          }}
        />
      </div>
    </ShopBody>
  );

  function rankOf(tile: DominoTile): string | undefined {
    return isTrump(tile) ? t.trump : isAce(tile) ? t.ace : undefined;
  }

  function panelOf(tile: DominoTile) {
    const key = tileKey(tile);
    const level = vaultLevel(vault, tile);
    const rank = rankOf(tile);
    const item = nextEngraving(tile, level);
    const last = level === 0 ? undefined : nextEngraving(tile, (level - 1) as VaultLevel);
    return {
      name: rank === undefined ? key : `${key} ${rank}`,
      content: (
        <VaultPanel
          key={key}
          tile={tile}
          name={key}
          rank={rank}
          vault={vault}
          lit={level > vaultLevel(before, tile)}
          next={item === undefined ? null : { item, state: itemState(item, shopper), vault: vaultString([...owned, item.id]) }}
          bought={last !== undefined && last.id === bought ? last : null}
          news={setsCompleted(known, owned).length === 0 ? null : <VaultNews locale={locale} before={known} owned={owned} onGo={onPickItem} />}
          onFinished={() => pyramid.current?.querySelector<HTMLElement>(`[data-tile="${key}"]`)?.focus({ preventScroll: true })}
          labels={t}
          locale={locale}
          buying={buying}
          problem={problem}
          actions={{
            ...actions,
            onBuy: (engraving) => {
              setKnown(owned);
              actions.onBuy(engraving);
            }
          }}
        />
      )
    };
  }
}
