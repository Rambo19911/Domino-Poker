import { TILE } from "../crystal/frozenCrest";
import type { Point, SignKind } from "./pieces";

/** The box of a tile, in pixels of the table. */
export const sizeOf = (isLying: boolean): Point => (isLying ? [TILE.height, TILE.width] : [TILE.width, TILE.height]);

/** Beside the mark of a charged tile, which has the right corner. */
const BESIDE_CHARGE = 20;

/**
 * Where the middle of the sign is: on a back in its middle, on a tile whose value is seen over its upper edge, which is on
 * the left of one that lies.
 */
export function signPlace(on: SignKind, { isLying = false, isCharged = false }: { readonly isLying?: boolean; readonly isCharged?: boolean } = {}): Point {
  const [wide, high] = sizeOf(isLying);
  if (on === "back") return [wide / 2, high / 2];
  return isLying ? [-3, high / 2] : [isCharged ? BESIDE_CHARGE : wide / 2, -3];
}
