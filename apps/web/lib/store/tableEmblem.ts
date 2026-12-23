import type { PublicLoadout } from "@domino-poker/shared";

import { artPath } from "./shopArt";

/** The picture in the middle of a table. */
export interface TableEmblem {
  readonly src: string;
  /** The one whose table it is wears it. Otherwise it is the game's own mark, which is drawn fainter. */
  readonly worn: boolean;
}

/** The emblem of the table's host (`host`: what they wear), or the game's own `mark`: with no host, with a guest or a bot for one, and with one who wears no emblem. */
export function tableEmblem(mark: string, host?: PublicLoadout): TableEmblem {
  const src = host?.medallion === undefined ? undefined : artPath(host.medallion);
  return src === undefined ? { src: mark, worn: false } : { src, worn: true };
}
