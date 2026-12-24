import type { PublicKey } from "./avatarCatalog.js";
import type { ListLook } from "./loadout.js";

/** One player in the list of a day's pyramid, as everyone may see it. */
export interface PyramidRow {
  /** From 1. */
  readonly place: number;
  readonly publicKey: PublicKey;
  readonly username: string;
  /** As `publicAvatarKey` makes it. */
  readonly avatar: string;
  /** What the player wears; missing when it could not be read. */
  readonly loadout?: ListLook | undefined;
  /** How often a tile was put into a pocket. */
  readonly parks: number;
  /** From the first look at the deal to the cleared pyramid, by the server's clock. */
  readonly timeMs: number;
}
