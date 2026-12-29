"use client";

import type { CrestSetting, PublicLoadout, WornCrest } from "@domino-poker/shared";
import { useContext, useEffect, useState } from "react";

import { whenIdle } from "../../lib/idle";
import { loadPicture } from "../../lib/slam/picture";
import { TileDown } from "../../lib/slam/useLanding";
import { useSwitches } from "../../lib/switches/useSwitches";
import { AROUND_CREST, seatCrestAddress, settingAddress } from "../../lib/teams/crestUrl";

/**
 * The crest of a player's team on the rim of their picture, on the setting its crystal has earned it. It stands beside the
 * circle, which would cut it off, in a box that is placed (seat-crest.css). Nothing is said of it aloud: it names no team,
 * and the player's card does.
 */
export function SeatCrest({ look }: { readonly look: PublicLoadout | undefined }) {
  const isOn = useSwitches().isOn("teams");
  return isOn && look?.crest ? <ArrivingCrest crest={look.crest} /> : null;
}

/** Not there until its pictures are, nor where one of them does not come: the seat is whole without it. */
function ArrivingCrest({ crest }: { readonly crest: WornCrest }) {
  const shown = useArrived(crest);
  if (shown === null) return null;
  return (
    <span className="seatCrest" aria-hidden="true">
      <SettingPicture setting={shown.setting} />
      <img src={seatCrestAddress(shown.code)} alt="" draggable={false} />
    </span>
  );
}

/** The setting alone, for a box as large as the crest that lies over it. `loading`: "lazy" where the box may be hidden. */
export function SettingPicture({ setting, loading }: { readonly setting: CrestSetting; readonly loading?: "lazy" }) {
  const address = settingAddress(setting);
  return address === null ? null : <img className="crestSetting" style={AROUND_CREST} src={address} alt="" loading={loading} draggable={false} />;
}

/**
 * The crest as far as its pictures are here: they are asked for when the browser is at rest and no tile is on its way, and
 * put on then too. Until a new setting has come the last one stays; another crest is another team's, and nothing stands
 * for it. What does not come is not asked for again.
 */
function useArrived({ code, setting }: WornCrest): WornCrest | null {
  const isDown = useContext(TileDown);
  const [last, setLast] = useState<{ readonly crest: WornCrest; readonly isHere: boolean } | null>(null);
  const isAnswered = last?.crest.code === code && last.crest.setting === setting;
  const isWaitedFor = isDown && !isAnswered;
  useEffect(() => {
    if (!isWaitedFor) return undefined;
    let isOver = false;
    const crest = { code, setting };
    const stop = whenIdle(() => {
      void arrives(crest).then((isHere) => isOver || setLast({ crest, isHere }));
    });
    return () => {
      isOver = true;
      stop();
    };
  }, [isWaitedFor, code, setting]);
  return last?.isHere && last.crest.code === code ? last.crest : null;
}

/** Whether both can be drawn at once. */
function arrives({ code, setting }: WornCrest): Promise<boolean> {
  const pictures = [seatCrestAddress(code), settingAddress(setting)].filter((address) => address !== null);
  return Promise.all(pictures.map(loadPicture)).then(
    () => true,
    () => false
  );
}
