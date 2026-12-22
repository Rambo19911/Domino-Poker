import type { TableMoment } from "../audio/tableMoment";
import { soundsBetween } from "../audio/tableSounds";
import type { TableCue } from "./conductor";

const EVENTS: Readonly<Record<ReturnType<typeof soundsBetween>[number], "play" | TableCue | null>> = {
  deal: "deal",
  tilePlaced: "play",
  trickComplete: "trickEnd",
  roundWin: "roundEnd",
  matchWin: "win",
  bidClick: null
};

/**
 * What happened at a table from one moment of it to the next. It is what its sounds
 * tell, by the same rule: nothing for a page loaded again, for who joins midway or
 * after a gap, and nothing for another drawing of the same moment.
 */
export function tableEvents(before: TableMoment | null, after: TableMoment): readonly ("play" | "blocked" | TableCue)[] {
  const blocked = after.blocked === true && before !== null && before.blocked !== true && before.round === after.round;
  return [...soundsBetween(before, after).flatMap((sound) => EVENTS[sound] ?? []), ...(blocked ? (["blocked"] as const) : [])];
}
