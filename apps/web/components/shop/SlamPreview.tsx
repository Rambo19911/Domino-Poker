"use client";

import { tileKey, type DominoTile } from "@domino-poker/core";
import type { StoreItem } from "@domino-poker/shared";
import { useEffect, useState, type ReactNode } from "react";

import type { TableMoment } from "../../lib/audio/tableMoment";
import { effectsAllowed } from "../../lib/effects/motion";
import { slamFx } from "../../lib/slam/effects";
import type { TablePlay } from "../../lib/slam/player";
import { LIGHTNING } from "../../lib/slam/strike";
import { useLanding } from "../../lib/slam/useLanding";
import { artPath } from "../../lib/store/shopArt";
import type { ShopTexts } from "../../lib/store/texts";
import { tableEffects } from "../../lib/tableEffects";
import { DominoTileView, HiddenTile } from "../DominoTileView";
import { SlamEffect } from "../SlamEffect";
import { Button } from "../ui/Button";
import { PlayIcon } from "./PlayIcon";

const TRICK: readonly DominoTile[] = [{ side1: 5, side2: 3 }, { side1: 6, side2: 6 }, { side1: 1, side2: 1 }, { side1: 4, side2: 2 }, { side1: 3, side2: 0 }];
/** The tile that is slammed lies in the middle, so that the effect is seen on all sides of it. */
const NTH = 3;
/** With Lightning the last of them is another player's, face down until it is struck. */
const HELD = TRICK[4]!;
/** The knock of a tile is not heard here: the sounds of a table are other items. An effect with sounds of its own is. */
const SILENT = (): void => undefined;

/** Whether a slam or a victory is played at a table on this device. */
export function useSlamsPlayed(): boolean {
  return tableEffects.use() && effectsAllowed();
}

/** The slam as a table plays it, on a small one: once as it comes on the screen, and again each time `again` grows. A still picture where tables play none. */
export function SlamPreview({ item, again }: { readonly item: StoreItem | null; readonly again: number }) {
  if (useSlamsPlayed()) return <SmallTable effect={item?.id} again={again} />;
  return item === null ? <SmallTrick /> : <img className="shopPreviewArt" src={artPath(item.id)} alt="" draggable={false} />;
}

function SmallTable({ effect, again }: { readonly effect: string | undefined; readonly again: number }) {
  // The table is seen first, and the tile is played on it: once the pictures of its effect are there, if it has any.
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const load = slamFx(effect)?.load;
    if (load === undefined) setOpen(true);
    else void load().then(() => setOpen(true));
  }, [effect]);
  const moment: TableMoment = { round: 1, tiles: (open ? 1 : 0) + again, tricks: 0, over: null, countdown: null, fromStart: false };
  const strikes = effect === LIGHTNING;
  const trick = strikes ? TRICK.slice(0, -1) : TRICK;
  const play: TablePlay = { effect, moment: { power: 1, shake: "full", reach: "table" }, nth: NTH, of: trick.length, onShow: true, hit: strikes ? tileKey(HELD) : undefined };
  const { down, onCue } = useLanding(moment, play, SILENT);
  return (
    <>
      <SmallTrick tiles={trick}>{strikes ? <HeldTile isUp={open && down} /> : null}</SmallTrick>
      <SlamEffect moment={moment} play={play} live onCue={onCue} />
    </>
  );
}

function SmallTrick({ tiles = TRICK, children }: { readonly tiles?: readonly DominoTile[]; readonly children?: ReactNode }) {
  return (
    <div className="slamStage">
      {tiles.map((tile) => (
        <div key={`${tile.side1}-${tile.side2}`} className="slamStageTile">
          <DominoTileView tile={tile} />
        </div>
      ))}
      {children}
    </div>
  );
}

/** Its own words are beside the table: what Lightning does. */
function HeldTile({ isUp }: { readonly isUp: boolean }) {
  if (!isUp) return <HiddenTile orientation="vertical" />;
  return (
    <span className="revealedTile" data-revealed={tileKey(HELD)}>
      <span className="revealedSides">
        <HiddenTile orientation="vertical" />
        <DominoTileView tile={HELD} />
      </span>
    </span>
  );
}

/** Plays the slam or the victory once more; where tables play none, says so. */
export function SlamAgain({ onPlay, text }: { readonly onPlay: () => void; readonly text: ShopTexts }) {
  return (
    <div className="shopSample">
      {useSlamsPlayed() ? <PlayAgain onPlay={onPlay} text={text} /> : <span>{text("effectsOff")}</span>}
    </div>
  );
}

export function PlayAgain({ onPlay, text }: { readonly onPlay: () => void; readonly text: ShopTexts }) {
  return (
    <Button variant="secondary" onClick={onPlay}>
      <PlayIcon />
      <span>{text("playAgain")}</span>
    </Button>
  );
}
