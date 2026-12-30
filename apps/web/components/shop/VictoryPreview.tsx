"use client";

import { useEffect, useState } from "react";

import { getAppStrings } from "../../lib/i18n";
import { useLoadout } from "../../lib/store/LoadoutContext";
import { artPath } from "../../lib/store/shopArt";
import { victoryFx } from "../../lib/victory/effects";
import type { VictoryFx } from "../../lib/victory/effects/victoryFx";
import { readyFx } from "../../lib/victory/winner";
import { PlayerAvatar } from "../PlayerAvatar";
import { VictoryScene } from "../VictoryOverlay";
import type { PreviewProps } from "./ItemPreview";
import { useSlamsPlayed } from "./SlamPreview";

/** The effect as soon as it can be shown; null while its pictures are on their way. One whose pictures do not come gives way to the plain one, as at a table. */
function useAsked(fx: VictoryFx, isPlayed: boolean): VictoryFx | null {
  const [answered, setAnswered] = useState<VictoryFx | null>(null);
  const isMissing = "isHere" in fx && !fx.isHere();
  useEffect(() => {
    if (!isPlayed || !isMissing) return undefined;
    let isOver = false;
    void fx.load?.().then(() => {
      if (!isOver) setAnswered(fx);
    });
    return () => {
      isOver = true;
    };
  }, [fx, isPlayed, isMissing]);
  return isMissing && answered !== fx ? null : readyFx(fx);
}

/** The player as the winner of a match, in this effect: played as a slam is, and a still picture where tables play none. */
export function VictoryPreview({ item, player, again, locale }: PreviewProps) {
  const loadout = useLoadout();
  const isPlayed = useSlamsPlayed();
  const fx = useAsked(victoryFx(item?.id), isPlayed);
  if (isPlayed && fx !== null) {
    return <VictoryScene key={again} fx={fx} title={getAppStrings(locale).winner} winner={{ name: player.name, avatarSrc: player.avatarSrc, loadout }} />;
  }
  if (item === null) return <PlayerAvatar place="shop" src={player.avatarSrc} loadout={loadout} name={player.name} />;
  return <img className="shopPreviewArt" src={artPath(item.id)} alt="" draggable={false} />;
}
