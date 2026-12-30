"use client";

import type { DominoTile } from "@domino-poker/core";
import type { PublicLoadout } from "@domino-poker/shared";
import { useState, type CSSProperties } from "react";

import { pieceStyle } from "../../lib/crystal/sheet";
import { eyeCut, type SignKind } from "../../lib/eye/pieces";
import { signPlace } from "../../lib/eye/place";
import { wordsOf, type ShownEye } from "../../lib/eye/useShownEye";
import { eyeNews, type Eyed } from "../../lib/eye/view";
import type { VisualSeat } from "../../lib/mp/gameTableView";
import { centerPoint, REVEALED_POS } from "../../lib/mp/mobileLayout";
import { useWornCrest } from "../../lib/teams/useWornCrest";
import { tileLook } from "../../lib/tileLook";
import { HiddenTile, TilePips } from "../DominoTileView";

/**
 * What Crystal Eye leaves on a table, for a room, the cup and a game against the computer alike: a tile of clear glass for the
 * team that has it open, a back with an eye on it for everybody else, and the sign on the owner's own tile. `EyeEffect` finds
 * them here as they are opened, and draws in their `eyeAir`.
 */

const styleOf = (kind: Parameters<typeof eyeCut>[0]): CSSProperties => {
  const { sheet, piece } = eyeCut(kind);
  return pieceStyle(sheet, piece);
};
const GLASS = styleOf("glass");

/** The game's tile, made of clear glass whatever its player wears: that it is seen through is what it says. */
function GlassTile({ tile }: { readonly tile: DominoTile }) {
  const { marks } = tileLook(tile, "open", undefined);
  return (
    <span className="dominoTile" data-mat="eye-glass" data-st={marks.join(" ")}>
      <span className="glassInside">
        <i style={GLASS} />
      </span>
      <TilePips tile={tile} />
    </span>
  );
}

function Sign({ on, ...where }: { readonly on: SignKind; readonly isLying?: boolean; readonly isCharged?: boolean }) {
  const [left, top] = signPlace(on, where);
  return <i className="eyeSign" data-on={on} style={{ left, top }} />;
}

interface EyedTileProps {
  readonly one: Eyed;
  /** Whose it is. */
  readonly name: string;
  readonly say: ShownEye["say"];
  readonly look: PublicLoadout | undefined;
  readonly style: CSSProperties;
  readonly isLying?: boolean;
  /** Its back is drawn already, as a piece of the stone the whole hand is. */
  readonly isInStone?: boolean;
  /** Whose row it lies in; none on a phone. */
  readonly row?: VisualSeat;
}

/** Another player's tile that somebody has open. */
export function EyedTile({ one, name, say, look, style, isLying = false, isInStone = false, row }: EyedTileProps) {
  const { tile } = one;
  const words = say === null ? {} : { role: "img", "aria-label": wordsOf(say, one, name) };
  return (
    <span className={`revealedTile eyedTile ${isLying ? "lying" : ""} ${row === undefined ? "onPhone" : ""}`} data-eyed={one.name} data-row={row} style={style} {...words}>
      <span className="eyedMove">
        {isInStone ? null : <EyedBack look={look} isLying={isLying} isSeen={tile !== null} />}
        {tile === null ? null : (
          <span className="eyedFace">
            <span className="eyedHold">
              <GlassTile tile={tile} />
            </span>
          </span>
        )}
        <Sign on={tile === null ? "back" : "open"} isLying={isLying} />
        <span className="eyeAir" />
      </span>
    </span>
  );
}

/** `isSeen`: its value is, and the back is there only for the moment in which it turns to glass. */
function EyedBack({ look, isLying, isSeen }: { readonly look: PublicLoadout | undefined; readonly isLying: boolean; readonly isSeen: boolean }) {
  const crest = useWornCrest(look)?.code;
  return (
    <span className="eyedBack" data-seen={isSeen || undefined}>
      <span className="eyedHold">
        <HiddenTile orientation={isLying ? "horizontal" : "vertical"} back={look?.back} crest={crest} />
      </span>
    </span>
  );
}

/** A phone draws no backs but these, beside the avatar. `from`: how many places there are taken already. */
export function EyedTilesOnPhone({ tiles, seat, from, ...shown }: Pick<EyedTileProps, "name" | "say" | "look"> & { readonly tiles: readonly Eyed[]; readonly seat: VisualSeat; readonly from: number }) {
  // The first one last: a row that goes up would lay the next tile over the sign of the one below it.
  return tiles.map((one, nth) => <EyedTile key={one.name} one={one} style={centerPoint(REVEALED_POS[seat][from + nth]!)} {...shown} />).reverse();
}

/** On a tile in the player's own hand: it is no secret any more. Its button says so in words (`ownTile`). */
export function OwnEyed({ one, isCharged }: { readonly one: Eyed; readonly isCharged: boolean }) {
  return (
    <span className="eyedTile eyedOwn" data-eyed={one.name} aria-hidden="true">
      <span className="eyedMove">
        <Sign on="open" isCharged={isCharged} />
        <span className="eyeAir" />
      </span>
    </span>
  );
}

/** Tells a screen reader which tile was opened, as it is; not what was open before the table was. `nameOf`: null for the reader's own seat. */
export function EyeNews({ eye: { eyed, say }, nameOf }: { readonly eye: ShownEye; readonly nameOf: (seat: number) => string | null }) {
  const [seen, setSeen] = useState<{ readonly eyed: readonly Eyed[]; readonly news: Eyed | undefined }>({ eyed, news: undefined });
  const { opened, closed } = eyeNews(seen.eyed, eyed);
  if (opened.length > 0 || closed.length > 0) setSeen({ eyed, news: opened.at(-1) ?? seen.news });
  const news = eyed.find(({ name }) => name === seen.news?.name);
  return (
    <div className="srOnly" aria-live="polite">
      {news === undefined || say === null ? "" : wordsOf(say, news, nameOf(news.seat))}
    </div>
  );
}
