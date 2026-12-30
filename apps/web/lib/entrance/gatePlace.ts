import type { Point } from "../slam/geometry";
import { stagePlaces, tilesOn } from "../slam/tableTiles";

/** How far the gate reaches from its own point: to each side, up, and down with the name under it. In pixels of a computer's table, as every length of the gate. */
export const REACH = { side: 191, up: 232, down: 252 } as const;
/** A framed avatar on a computer's table, for which the gate is made. */
const FRAMED_AVATAR = 164;
/** The player's own tiles stay free by so much, and the edge of the table under a gate. */
const ROOM = 6;
/** A seat so far over the player's own tiles has nothing to do with them. */
const FAR_ABOVE = 250;

/** From the left edge to the right one: what a gate may cover. */
type Free = readonly [from: number, to: number];

const within = (value: number, from: number, to: number): number => Math.max(from, Math.min(to, value));

/** Where the gate of a seat stands: round the seat if it can, but inside the table and off the player's own tiles. */
export function gatePlace(seat: Point, [wide, high]: readonly [number, number], size = 1, [from, to]: Free = [0, wide]): Point {
  return {
    x: within(seat.x, from + REACH.side * size, to - REACH.side * size),
    y: within(seat.y - 30 * size, REACH.up * size + ROOM, high - REACH.down * size - 4)
  };
}

export interface Spot {
  readonly seat: Point;
  readonly gate: Point;
  readonly size: number;
  readonly phone: boolean;
}

/** Where the gate stands for an avatar on its table. */
export function spotOf(stage: HTMLElement, avatar: HTMLElement): Spot {
  const { phone, hand } = tilesOn(stage);
  const { placeOf } = stagePlaces(stage);
  const seat = placeOf(avatar).centre;
  const { offsetWidth: wide, offsetHeight: high } = stage;
  const size = phone ? avatar.offsetWidth / FRAMED_AVATAR : 1;
  // On a phone there is no room beside them: the gate stands over the tiles while the table counts, and nobody can play then.
  const tiles = phone ? [] : hand.map(placeOf);
  return { seat, size, phone, gate: gatePlace(seat, [wide, high], size, besideTiles(seat, tiles, wide)) };
}

function besideTiles(seat: Point, tiles: readonly { readonly centre: Point; readonly width: number; readonly height: number }[], wide: number): Free {
  const [first] = tiles;
  if (first === undefined || seat.y < first.centre.y - first.height / 2 - FAR_ABOVE) return [0, wide];
  const from = Math.min(...tiles.map(({ centre, width }) => centre.x - width / 2)) - ROOM;
  const to = Math.max(...tiles.map(({ centre, width }) => centre.x + width / 2)) + ROOM;
  return seat.x < from ? [0, from] : [to, wide];
}
