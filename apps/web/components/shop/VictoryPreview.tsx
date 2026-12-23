"use client";

import { getAppStrings } from "../../lib/i18n";
import { useLoadout } from "../../lib/store/LoadoutContext";
import { artPath } from "../../lib/store/shopArt";
import { victoryFx } from "../../lib/victory/effects";
import { PlayerAvatar } from "../PlayerAvatar";
import { VictoryScene } from "../VictoryOverlay";
import type { PreviewProps } from "./ItemPreview";
import { useSlamsPlayed } from "./SlamPreview";

/** The player as the winner of a match, in this effect: played as a slam is, and a still picture where tables play none. */
export function VictoryPreview({ item, player, again, locale }: PreviewProps) {
  const loadout = useLoadout();
  if (useSlamsPlayed()) {
    return <VictoryScene key={again} fx={victoryFx(item?.id)} title={getAppStrings(locale).winner} winner={{ name: player.name, avatarSrc: player.avatarSrc, loadout }} />;
  }
  if (item === null) return <PlayerAvatar place="shop" src={player.avatarSrc} loadout={loadout} name={player.name} />;
  return <img className="shopPreviewArt" src={artPath(item.id)} alt="" draggable={false} />;
}
