"use client";

import type { DominoTile } from "@domino-poker/core";
import type { StoreItem } from "@domino-poker/shared";
import { useEffect, useState } from "react";

import type { TableMoment } from "../../lib/audio/tableMoment";
import { effectsAllowed } from "../../lib/effects/motion";
import type { TablePlay } from "../../lib/slam/player";
import { artPath } from "../../lib/store/shopArt";
import type { ShopTexts } from "../../lib/store/texts";
import { tableEffects } from "../../lib/tableEffects";
import { DominoTileView } from "../DominoTileView";
import { SlamEffect } from "../SlamEffect";
import { Button } from "../ui/Button";
import { PlayIcon } from "./PlayIcon";

const TRICK: readonly DominoTile[] = [{ side1: 5, side2: 3 }, { side1: 6, side2: 6 }, { side1: 1, side2: 1 }, { side1: 4, side2: 2 }, { side1: 3, side2: 0 }];
/** The tile that is slammed lies in the middle, so that the effect is seen on all sides of it. */
const NTH = 3;
/** Nothing is heard here: the sounds of a table are other items. */
const SILENT = (): void => undefined;

/** Whether a slam is played at a table on this device. */
export function useSlamsPlayed(): boolean {
  return tableEffects.use() && effectsAllowed();
}

/** The slam as a table plays it, on a small one: once as it comes on the screen, and again each time `again` grows. A still picture where tables play none. */
export function SlamPreview({ item, again }: { readonly item: StoreItem | null; readonly again: number }) {
  if (useSlamsPlayed()) return <SmallTable effect={item?.id} again={again} />;
  return item === null ? <SmallTrick /> : <img className="shopPreviewArt" src={artPath(item.id)} alt="" draggable={false} />;
}

function SmallTable({ effect, again }: { readonly effect: string | undefined; readonly again: number }) {
  // The table is seen first, and the tile is played on it.
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(true), []);
  const moment: TableMoment = { round: 1, tiles: (open ? 1 : 0) + again, tricks: 0, over: null, countdown: null, fromStart: false };
  const play: TablePlay = { effect, moment: { power: 1, shake: "full", reach: "table" }, nth: NTH, of: TRICK.length };
  return (
    <>
      <SmallTrick />
      <SlamEffect moment={moment} play={play} live onCue={SILENT} />
    </>
  );
}

function SmallTrick() {
  return (
    <div className="slamStage">
      {TRICK.map((tile) => (
        <div key={`${tile.side1}-${tile.side2}`} className="slamStageTile">
          <DominoTileView tile={tile} />
        </div>
      ))}
    </div>
  );
}

/** Plays the slam once more; where tables play none, says so. */
export function SlamAgain({ onPlay, text }: { readonly onPlay: () => void; readonly text: ShopTexts }) {
  return (
    <div className="shopSample">
      {useSlamsPlayed() ? (
        <Button variant="secondary" onClick={onPlay}>
          <PlayIcon />
          <span>{text("playAgain")}</span>
        </Button>
      ) : (
        <span>{text("effectsOff")}</span>
      )}
    </div>
  );
}
