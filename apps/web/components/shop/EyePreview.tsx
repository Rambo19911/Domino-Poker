"use client";

import type { DominoTile } from "@domino-poker/core";
import { useEffect, useRef, useState, type RefObject } from "react";

import type { TableMoment } from "../../lib/audio/tableMoment";
import { crystalMoves } from "../../lib/crystal/motion";
import type { EyePlace } from "../../lib/eye/buttonPlace";
import type { OtherPlayer } from "../../lib/eye/hands";
import type { JewelState } from "../../lib/eye/jewel";
import { askForEye } from "../../lib/eye/pictures";
import { eyeAt } from "../../lib/eye/useShownEye";
import { useTableEye } from "../../lib/eye/useTableEye";
import type { EyeView } from "../../lib/eye/view";
import { getAppStrings, type Locale } from "../../lib/i18n";
import type { EyePress } from "../../lib/sp/spTable";
import { useEarnedTitle, useLoadout } from "../../lib/store/LoadoutContext";
import { picturePath } from "../../lib/store/shopArt";
import { EyeControls } from "../EyeButton";
import { EyeEffect } from "../mp/EyeEffect";
import { EyeNews } from "../mp/EyeTiles";
import { OtherHand } from "../mp/OtherHand";
import { PlayerAvatar } from "../PlayerAvatar";
import type { PreviewProps, ShopPlayer } from "./ItemPreview";
import { useSlamsPlayed } from "./SlamPreview";
import { usePhone } from "./usePhone";

/** What the three others hold, from their avatars outwards. */
const HANDS: Readonly<Record<1 | 2 | 3, readonly DominoTile[]>> = {
  1: [{ side1: 5, side2: 3 }, { side1: 1, side2: 1 }, { side1: 6, side2: 0 }],
  2: [{ side1: 4, side2: 2 }, { side1: 6, side2: 6 }, { side1: 3, side2: 2 }],
  3: [{ side1: 6, side2: 5 }, { side1: 4, side2: 0 }, { side1: 5, side2: 5 }]
};
const SEATS = [1, 2, 3] as const;

/** The rows of the game's own table, brought together: a side at each side, and one above. */
const MOVED = { 0: [0, 0], 1: [-71, -209], 2: [-439, -39], 3: [-693, -322] } as const;
const PLACE: EyePlace = { at: [366, 358], isPhone: false, sample: { moved: MOVED } };

/** Nothing is played here. */
const MOMENT: TableMoment = { round: 1, tiles: 0, tricks: 0, over: null, countdown: null, fromStart: false };
const NO_LIGHTNING = { revealed: [], newest: null } as const;

/** Crystal Eye to be tried on a table that is not real, as often as one likes; a still picture where tables play no effects. */
export function EyePreview({ item, player, again, locale }: PreviewProps) {
  const isPlayed = useSlamsPlayed() && crystalMoves();
  if (item === null) return null;
  if (!isPlayed) return <img className="shopPreviewArt" src={picturePath(item.id)} alt="" draggable={false} />;
  return <SmallTable key={again} player={player} locale={locale} />;
}

const seenOf = (opened: EyePress | null): EyeView => {
  if (opened === null) return { ownEye: "ready" };
  const { seat, back } = opened;
  const count = (nth: number): number => (nth === seat ? 1 : 0);
  return { ownEye: "spent", eyed: [0, count(1), count(2), count(3)], eyeTiles: [{ seat, tile: HANDS[seat as 1 | 2 | 3][back]! }] };
};

function SmallTable({ player, locale }: { readonly player: ShopPlayer; readonly locale: Locale }) {
  const labels = getAppStrings(locale);
  const [opened, setOpened] = useState<EyePress | null>(null);
  const eye = seenOf(opened);
  const others = SEATS.map((seat): OtherPlayer => ({ seat, side: seat, name: `${labels.mpBot} ${seat}`, look: undefined, count: HANDS[seat].length }));
  const tableEye = useTableEye({
    eye,
    me: 0,
    revealed: undefined,
    shown: [],
    looks: [],
    localeCode: labels.localeCode,
    others,
    turn: useEyeHere() ? "sample" : undefined,
    onOpen: (press) => (setOpened(press), true)
  });
  const { shown, use } = tableEye;
  const isPhone = usePhone();
  const stage = useRef<HTMLDivElement>(null);
  usePlayedByItself(stage, isPhone ? use!.state : null);
  return (
    <>
      <div ref={stage} className="slamStage eyeStage" inert={isPhone}>
        {others.map(({ seat, side, name, count }) => (
          <div key={seat} className="eyeStageHand" style={{ left: MOVED[side][0], top: MOVED[side][1] }}>
            <OtherHand labels={labels} name={name} seat={side} count={count} open={[]} {...eyeAt(shown, seat)} look={undefined} isTurn={false} />
          </div>
        ))}
        <PlayerAvatar place="table" src={player.avatarSrc} loadout={useLoadout()} name={player.name} title={useEarnedTitle()} />
        <EyeControls eye={tableEye} place={PLACE} />
      </div>
      <EyeEffect eye={shown} moment={MOMENT} lightning={NO_LIGHTNING} live />
      <EyeNews eye={shown} nameOf={(seat) => others.find((one) => one.seat === seat)?.name ?? null} />
    </>
  );
}

/** Its pictures have come, or will not. */
function useEyeHere(): boolean {
  const [isHere, setHere] = useState(false);
  useEffect(() => {
    let isLeft = false;
    void askForEye().then(() => {
      if (!isLeft) setHere(true);
    });
    return () => void (isLeft = true);
  }, []);
  return isHere;
}

/** What is pressed next, and how long after what came before it. */
const PRESSES: Partial<Record<JewelState, { readonly what: string; readonly nth: number; readonly after: number }>> = {
  may: { what: ".eyeButton", nth: 0, after: 1_100 },
  armed: { what: ".eyeTouch", nth: 4, after: 900 }
};

/** In a phone's small strip the tiles are too small for a finger. `state`: null where the player presses. */
function usePlayedByItself(stage: RefObject<HTMLElement | null>, state: JewelState | null): void {
  useEffect(() => {
    const next = state === null ? undefined : PRESSES[state];
    if (next === undefined) return undefined;
    const timer = setTimeout(() => stage.current!.querySelectorAll<HTMLElement>(next.what)[next.nth]?.click(), next.after);
    return () => clearTimeout(timer);
  }, [stage, state]);
}
