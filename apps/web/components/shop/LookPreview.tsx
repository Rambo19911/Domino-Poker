"use client";

import { loadoutPlace } from "@domino-poker/shared";
import { useEffect, useState } from "react";

import { crystalMoves } from "../../lib/crystal/motion";
import { useHere } from "../../lib/crystal/useHere";
import { useEarnedTitle, useLoadout } from "../../lib/store/LoadoutContext";
import { isLivingFrame, LIVING_FRAME_PIECES } from "../../lib/store/shopArt";
import type { ShopTexts } from "../../lib/store/texts";
import { PlayerAvatar, type PlayerAvatarProps } from "../PlayerAvatar";
import type { PreviewProps } from "./ItemPreview";
import { PlayAgain } from "./SlamPreview";

type AtTable = Pick<PlayerAvatarProps, "isTurn" | "tricks">;

/** The player as at a table, in all they wear now but for the item in its place; the standard look leaves that empty. */
export function LookPreview({ kind, item, player, atTable }: PreviewProps & { readonly atTable?: AtTable }) {
  const worn = useLoadout();
  const place = loadoutPlace(kind);
  const look = place === undefined ? worn : { ...worn, [place]: item?.id };
  return <PlayerAvatar place="shop" src={player.avatarSrc} loadout={look} name={player.name} title={useEarnedTitle()} {...atTable} />;
}

/** The one frame that answers a table: the player's turn comes, and then they win a trick. Once as it is picked, and again each time `again` grows. */
export function FramePreview(shown: PreviewProps) {
  const plays = isLivingFrame(shown.item?.id) && crystalMoves();
  const isHere = useHere(LIVING_FRAME_PIECES, plays);
  return <LookPreview {...shown} atTable={useMoments(plays && isHere, shown.again)} />;
}

const CALM: AtTable = { isTurn: false, tricks: 0 };
/** Of a table, each so many ms after it is asked for: the light in the crystals pulses twice before the trick. */
const MOMENTS: readonly (readonly [number, AtTable])[] = [
  [500, { isTurn: true, tricks: 0 }],
  [4_900, { isTurn: false, tricks: 1 }]
];

function useMoments(isPlayed: boolean, again: number): AtTable {
  const [now, setNow] = useState(CALM);
  useEffect(() => {
    if (!isPlayed) return undefined;
    setNow(CALM);
    const timers = MOMENTS.map(([after, moment]) => setTimeout(() => setNow(moment), after));
    return () => timers.forEach(clearTimeout);
  }, [isPlayed, again]);
  return now;
}

/** Nothing for a frame that only lies there, and where there is no motion to see again. */
export function FrameAgain({ id, onPlay, text }: { readonly id: string | undefined; readonly onPlay: () => void; readonly text: ShopTexts }) {
  return isLivingFrame(id) && crystalMoves() ? <div className="shopSample"><PlayAgain onPlay={onPlay} text={text} /></div> : null;
}
