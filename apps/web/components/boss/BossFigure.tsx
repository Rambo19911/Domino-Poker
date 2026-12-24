"use client";

import { useEffect, useState } from "react";

import { bossFigureClip } from "../../lib/boss/bossArt";
import { BOSSES, type Boss } from "../../lib/boss/bosses";
import { artPath } from "../../lib/store/shopArt";
import { LivePicture } from "../live/LivePicture";

/** The first has been seen at rest, then one after another calls the player to the table. */
const FIRST_MS = 2_500;
const EACH_MS = 6_500;

/** How many times a boss has called by now: the last call is that of the boss in this place of the row, round and round. */
export function useCalls(): number {
  const [calls, setCalls] = useState(0);
  useEffect(() => {
    let timer = window.setTimeout(call, FIRST_MS);
    function call(): void {
      timer = window.setTimeout(call, EACH_MS);
      if (!document.hidden) setCalls((before) => before + 1);
    }
    return () => window.clearTimeout(timer);
  }, []);
  return calls;
}

/** A boss in the arena. `calls`: of all three (`useCalls`). */
export function BossFigure({ boss, calls }: { readonly boss: Boss; readonly calls: number }) {
  const isCalling = calls > 0 && BOSSES[(calls - 1) % BOSSES.length] === boss;
  return (
    <span className="bossFigure">
      <LivePicture still={artPath(boss.id)!} loop={bossFigureClip(boss.id, "idle")} cue={isCalling ? { key: String(calls), clip: bossFigureClip(boss.id, "taunt") } : null} width={600} height={800} />
    </span>
  );
}
