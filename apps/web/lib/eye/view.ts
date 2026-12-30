import { tileEquals, tileKey, type DominoTile, type RevealedTile } from "@domino-poker/core";
import type { PlayerSnapshot } from "@domino-poker/core/multiplayer";

/**
 * What a table shows of Crystal Eye, told only from what its page is sent. An opened tile has its value for the team of who
 * opened it and for its owner. For everybody else it is one more in a count: there is no value here that could be drawn, read
 * out or found in the page. Who opened it is told to nobody.
 */

/** As a player's own view of a room has it; the cup and the table against bots say the same. */
export type EyeView = Pick<PlayerSnapshot, "eyed" | "eyeTiles" | "ownEyed" | "ownEye">;

export const NO_EYE: EyeView = {};

/** What a message says of the Eye, and nothing else of it. */
export const eyeOf = ({ eyed, eyeTiles, ownEyed, ownEye }: EyeView): EyeView => ({ eyed, eyeTiles, ownEyed, ownEye });

/** A tile in a hand that somebody has open, as far as this page is told. */
export interface Eyed {
  /** The same from one view to the next, and no other tile's. */
  readonly name: string;
  readonly seat: number;
  /** Null: only that there is one. */
  readonly tile: DominoTile | null;
}

/** A press on a back: `back` counts from 0, from the avatar, the tiles of `seat` that lie face down for who presses. */
export interface TouchedBack {
  readonly seat: number;
  readonly back: number;
}

const SEATS = [0, 1, 2, 3] as const;

const countAt = ({ eyed }: EyeView, seat: number): number => eyed?.[seat] ?? 0;

/** Seat by seat, first those this page may know. `me`: the seat the view is for; undefined for who only watches. */
export function eyedTiles(view: EyeView, me: number | undefined): readonly Eyed[] {
  const { eyeTiles = [], ownEyed = [] } = view;
  return SEATS.flatMap((seat) => {
    const tiles = seat === me ? ownEyed : eyeTiles.filter((one) => one.seat === seat).map(({ tile }) => tile);
    const known = tiles.map((tile): Eyed => ({ name: `${seat}:${tileKey(tile)}`, seat, tile }));
    const others = Math.max(0, countAt(view, seat) - known.length);
    return [...known, ...Array.from({ length: others }, (_, nth): Eyed => ({ name: `${seat}:${nth}`, seat, tile: null }))];
  });
}

const without = (all: readonly Eyed[], those: readonly Eyed[]): readonly Eyed[] => all.filter(({ name }) => !those.some((one) => one.name === name));

/** What has been opened between two views, and what is not open any more. */
export const eyeNews = (before: readonly Eyed[], now: readonly Eyed[]): { readonly opened: readonly Eyed[]; readonly closed: readonly Eyed[] } => ({
  opened: without(now, before),
  closed: without(before, now)
});

/**
 * What is still shown while a strike of Lightning is in the air: a tile it turns up is told open to everybody at once, but
 * seen only as the strike lands, and stays eyed until then. `struck`: the tiles of such strikes; `shown`: what was seen last.
 */
export function untilStruck(shown: EyeView, now: EyeView, struck: readonly RevealedTile[]): EyeView {
  const held = struck.filter(({ seat }) => countAt(shown, seat) > countAt(now, seat));
  if (held.length === 0) return now;
  const isHeld = (tile: DominoTile): boolean => held.some((one) => tileEquals(one.tile, tile));
  const [first, second, third, fourth] = SEATS.map((seat) => countAt(now, seat) + held.filter((one) => one.seat === seat).length) as [number, number, number, number];
  return {
    ...now,
    eyed: [first, second, third, fourth],
    eyeTiles: [...(now.eyeTiles ?? []), ...(shown.eyeTiles ?? []).filter(({ tile }) => isHeld(tile))],
    ownEyed: [...(now.ownEyed ?? []), ...(shown.ownEyed ?? []).filter(isHeld)]
  };
}

/** The tiles of a hand by what this page sees of them. */
export interface HandInView {
  /** Open to this page by the Eye. */
  readonly seen: number;
  /** Face down, those with an eye on them first. */
  readonly backs: number;
  readonly eyedBacks: number;
}

/**
 * Which back has left a hand since `before`, counted from 0 as in a press; undefined where nobody may tell. `touched`: the one
 * this page has pressed itself. On any other page the tile is opened where the first back lies.
 */
export function goneBack(before: HandInView, now: HandInView, touched = 0): number | undefined {
  if (now.seen > before.seen) return touched;
  return now.eyedBacks < before.eyedBacks && now.backs < before.backs ? before.eyedBacks - 1 : undefined;
}
