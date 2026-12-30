import type { PublicLoadout } from "@domino-poker/shared";

import { artPath } from "./shopArt";

/** The picture in the middle of a table. */
export interface TableEmblem {
  readonly src: string;
  /** The one whose table it is wears it. Otherwise it is the game's own mark, which is drawn fainter. */
  readonly worn: boolean;
  /** The item it is of, where it is worn: some are heard as the table opens. */
  readonly item?: string;
}

/** The emblem of the table's host (`host`: what they wear), or the game's own `mark`: with no host, with a guest or a bot for one, and with one who wears no emblem. */
export function tableEmblem(mark: string, host?: PublicLoadout): TableEmblem {
  const item = host?.medallion;
  const src = item === undefined ? undefined : artPath(item);
  return item === undefined || src === undefined ? { src: mark, worn: false } : { src, worn: true, item };
}
