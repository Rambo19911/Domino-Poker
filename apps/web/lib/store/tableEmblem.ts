import type { GameState } from "@domino-poker/core";
import type { PublicLoadout, WornCrest } from "@domino-poker/shared";

import { artPath, isCrestHologram } from "./shopArt";

/** The picture in the middle of a table. */
export interface TableEmblem {
  readonly src: string;
  /** The one whose table it is wears it. Otherwise it is the game's own mark, which is drawn fainter. */
  readonly worn: boolean;
  /** The item it is of, where it is worn: some are heard as the table opens. */
  readonly item?: string;
  /** Whose crest stands in it: of an emblem that shows one. */
  readonly crest?: WornCrest;
}

/** What the emblem of a table answers. */
export interface RoundSeen {
  /** The table opens later: what is said before its start lies over its middle. */
  readonly isToOpen?: boolean;
  /** The tricks taken this round; undefined in a game without any. */
  readonly tricks?: number;
  /** All its tiles are played, and those of the last trick are gone. */
  readonly isOver: boolean;
}

/** The same of Domino Poker against bots. */
export const spRoundSeen = ({ completedTricks, phase }: Pick<GameState, "completedTricks" | "phase">): RoundSeen => ({ tricks: completedTricks.length, isOver: phase === "roundEnd" || phase === "gameEnd" });

/**
 * The emblem of the table's host (`host`: what they wear), or the game's own `mark`: with no host, with a guest or a bot for
 * one, and with one who wears no emblem. In place of the mark stands the hologram of a team where one of those `seated` wears
 * it: of the first of them.
 */
export function tableEmblem(mark: string, host?: PublicLoadout, seated: readonly (PublicLoadout | undefined)[] = []): TableEmblem {
  const look = drawn(host) ? host : seated.find((one) => isCrestHologram(one?.medallion));
  const { medallion: item, crest } = look ?? {};
  const src = item && artPath(item);
  if (!item || !src) return { src: mark, worn: false };
  return { src, worn: true, item, ...(isCrestHologram(item) && crest && { crest }) };
}

/** They wear an emblem that this version can draw. */
const drawn = (look: PublicLoadout | undefined): boolean => look?.medallion !== undefined && artPath(look.medallion) !== undefined;
