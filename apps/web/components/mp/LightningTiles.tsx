"use client";

import { tileKey, tileLabel, type DominoTile, type RevealedTile } from "@domino-poker/core";
import type { PublicLoadout } from "@domino-poker/shared";
import { useState, type CSSProperties, type ReactNode } from "react";

import type { AppStrings } from "../../lib/i18n";
import { NO_SHOWN_EYE, ownEyed, wordsOf, type ShownEye } from "../../lib/eye/useShownEye";
import type { VisualSeat } from "../../lib/mp/gameTableView";
import { centerPoint, REVEALED_POS } from "../../lib/mp/mobileLayout";
import { formatTemplate } from "../../lib/mp/seatLabel";
import { has } from "../../lib/slam/strike";
import type { ShownLightning } from "../../lib/slam/useLanding";
import { lightningTexts } from "../../lib/store/texts";
import { useWornCrest } from "../../lib/teams/useWornCrest";
import { DominoTileView, HiddenTile } from "../DominoTileView";

/**
 * What Lightning leaves on a table, for a room, a cup and a game against the computer
 * alike, and in Classic Domino too: another player's tile that lies open, the marks on the
 * viewer's own tiles, and the words for both.
 */

type Labels = Pick<AppStrings, "localeCode">;

interface OpenTileProps {
  readonly labels: Labels;
  readonly name: string;
  readonly tile: DominoTile;
  readonly lying?: boolean;
  readonly className?: string;
  readonly style: CSSProperties;
}

/** Another player's tile face up, as the game draws it: `children` are its back and its face, both standing. The back is for the effect that turns it (`lib/slam/turnedTile.ts`). */
export function TurnedUp({ labels, name, tile, lying = false, className = "", style, children }: OpenTileProps & { readonly children: ReactNode }) {
  return (
    <span className={`revealedTile ${lying ? "lying" : ""} ${className}`} data-revealed={tileKey(tile)} role="img" aria-label={openTileName(labels, name, tile)} style={style}>
      <span className="revealedSides">{children}</span>
    </span>
  );
}

/** The same with a tile of Domino Poker. */
export function OpenTile({ look, ...shown }: OpenTileProps & { readonly look: PublicLoadout | undefined }) {
  return (
    <TurnedUp {...shown}>
      <HiddenTile orientation="vertical" back={look?.back} crest={useWornCrest(look)?.code} />
      <DominoTileView tile={shown.tile} look={look} />
    </TurnedUp>
  );
}

/** A phone draws no tiles of the others but the open ones, beside the avatar. */
export function OpenTilesOnPhone({ labels, name, seat, tiles, look }: {
  readonly labels: Labels;
  readonly name: string;
  readonly seat: VisualSeat;
  readonly tiles: readonly DominoTile[];
  readonly look: PublicLoadout | undefined;
}) {
  return tiles.map((tile, nth) => (
    <OpenTile key={tileKey(tile)} labels={labels} name={name} tile={tile} look={look} className="onPhone" style={centerPoint(REVEALED_POS[seat][nth]!)} />
  ));
}

/** What a tile in the viewer's own hand says of Lightning and of Crystal Eye. */
export function ownTile({ labels, tile, lightning, eye = NO_SHOWN_EYE }: { readonly labels: Pick<AppStrings, "localeCode" | "playTile">; readonly tile: DominoTile; readonly lightning: ShownLightning; readonly eye?: ShownEye }) {
  const eyed = ownEyed(eye, tile);
  const words = [formatTemplate(labels.playTile, { tile: tileLabel(tile) }), ...(eyed !== undefined && eye.say !== null ? [wordsOf(eye.say, eyed, null)] : [])];
  return { eyed, ...markedTile({ localeCode: labels.localeCode, name: words.join(", "), tile, lightning }) };
}

/** The same for a tile whose button already has a `name`. */
export function markedTile({ localeCode, name: plain, tile, lightning }: { readonly localeCode: string; readonly name: string; readonly tile: DominoTile; readonly lightning: ShownLightning }) {
  const text = lightningTexts(localeCode);
  const isCharged = lightning.charged !== undefined && tileKey(lightning.charged) === tileKey(tile);
  const isOpen = has(lightning.revealed, { tile });
  const name = plain + (isCharged ? `, ${text.lightning}` : "");
  return { isCharged, button: { "aria-label": isOpen ? text.seen(name) : name, "data-revealed": isOpen ? tileKey(tile) : undefined } };
}

/** The viewer's own charged tile. Never drawn for anyone else's: nobody may learn that a player has one. */
export function ChargeMark() {
  return (
    <span className="chargeMark" aria-hidden="true">
      <svg viewBox="0 0 24 24">
        <path d="M13.6 1.8 4.6 13.4h5.7L8.9 22.2l10.5-12.7h-6.2z" />
      </svg>
    </span>
  );
}

/** Tells a screen reader which tile was turned up, once it is seen; not what was open before the table was. `nameOf`: null for the viewer's own seat. */
export function LightningNews({ labels, revealed, nameOf }: { readonly labels: Labels; readonly revealed: readonly RevealedTile[]; readonly nameOf: (seat: number) => string | null }) {
  const [seen, setSeen] = useState<{ readonly revealed: readonly RevealedTile[]; readonly news: RevealedTile | undefined }>({ revealed, news: undefined });
  const fresh = revealed.find((one) => !has(seen.revealed, one));
  if (fresh !== undefined || revealed.length !== seen.revealed.length) setSeen({ revealed, news: fresh ?? seen.news });
  const { news } = seen;
  if (news === undefined || !has(revealed, news)) return <NewsLine text="" />;
  const name = nameOf(news.seat);
  return <NewsLine text={name === null ? lightningTexts(labels.localeCode).ownRevealed(tileLabel(news.tile)) : openTileName(labels, name, news.tile)} />;
}

const NewsLine = ({ text }: { readonly text: string }) => <div className="srOnly" aria-live="polite">{text}</div>;

const openTileName = ({ localeCode }: Labels, name: string, tile: DominoTile): string => lightningTexts(localeCode).seen(`${name}: ${tileLabel(tile)}`);
