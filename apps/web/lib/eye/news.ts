import { tileEquals, type DominoTile, type RevealedTile } from "@domino-poker/core";

import type { TableMoment } from "../audio/tableMoment";
import { has } from "../slam/strike";
import { tableEvents } from "../slam/tableEvents";
import { eyeNews, type Eyed } from "./view";

/** A table as it was drawn. */
export interface EyeTable {
  readonly moment: TableMoment;
  readonly eyed: readonly Eyed[];
  /** What Lightning has turned up, once it is seen. */
  readonly revealed: readonly RevealedTile[];
  /** The newest tile of the round. */
  readonly newest: PlayedBy | null;
}

interface PlayedBy {
  readonly seat: number;
  readonly tile: DominoTile;
}

export interface EyeEvents {
  readonly opened: readonly Eyed[];
  /** The one that has just been played, if it was one of them. */
  readonly played: readonly Eyed[];
  /** Those that lie open for everybody now. */
  readonly struck: readonly Eyed[];
}

/** Who does not know the value of an opened tile knows whose it is. */
const isIt = ({ seat, tile }: Eyed, told: PlayedBy): boolean => seat === told.seat && (tile === null || tileEquals(tile, told.tile));

/** What happened to the opened tiles between two drawings of a table; nothing over the end of a round. */
export function eyeEvents(before: EyeTable, now: EyeTable): EyeEvents {
  if (before.moment.round !== now.moment.round) return { opened: [], played: [], struck: [] };
  const { opened, closed } = eyeNews(before.eyed, now.eyed);
  const { newest } = now;
  const isPlay = newest !== null && tableEvents(before.moment, now.moment).includes("play");
  const shown = now.revealed.filter((one) => !has(before.revealed, one));
  return {
    opened,
    // Of several backs with an eye the last one is gone: the others lie as they lay.
    played: isPlay ? closed.filter((one) => isIt(one, newest)).slice(-1) : [],
    struck: closed.filter((one) => shown.some((tile) => isIt(one, tile)))
  };
}
