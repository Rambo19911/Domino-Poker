import { tileEquals, tileKey, type DominoTile, type RevealedTile } from "@domino-poker/core";

import type { TableMoment } from "../audio/tableMoment";
import type { TableScene } from "../classic/scene";
import type { FivesScene } from "../fives/scene";
import type { MpGameTableView } from "../mp/gameTableView";
import { PASS_SLAM, TRUMP_SLAM } from "./moment";
import type { TablePlay } from "./player";
import { newestLaid, newestTrick } from "./tablePlay";

/**
 * What Lightning did at a table, told from what its messages show. Every mode of
 * every game gives the same `LightningFrame`; what the effects and the table make
 * of it is here once.
 */

export const LIGHTNING = "slam.lightning";

/** What a table shows of Lightning at one moment. */
export interface LightningFrame {
  /** The tiles it turned up that are still in a hand, for everyone to see. */
  readonly revealed: readonly RevealedTile[];
  /** The viewer's own charged tile; nobody is ever told of another's. */
  readonly charged?: DominoTile | undefined;
  /** The newest tile of the round and who played it; null before one is. */
  readonly newest: { readonly seat: number; readonly tile: DominoTile } | null;
}

export const NO_LIGHTNING: LightningFrame = { revealed: [], newest: null };

export interface Strike {
  /** Who played the charged tile. */
  readonly seat: number;
  /** The tile it turned up; null: every other tile was open already, or played. */
  readonly hit: RevealedTile | null;
}

type Moment = Pick<TableMoment, "round" | "tiles"> & { readonly lightning: LightningFrame };

/**
 * The strike of the one tile played between two moments of a table. None after a
 * gap: what is open is then only seen, for nobody can tell who struck it. A strike
 * that turned nothing up is known to the owner of the charge alone: the table never
 * says whose tile was charged.
 */
export function strikeBetween(before: Moment, after: Moment): Strike | null {
  const { newest, revealed } = after.lightning;
  if (newest === null || after.round !== before.round || after.tiles !== before.tiles + 1) return null;
  const hit = revealed.find((one) => !has(before.lightning.revealed, one));
  if (hit !== undefined) return { seat: newest.seat, hit };
  const { charged } = before.lightning;
  return charged !== undefined && tileEquals(charged, newest.tile) ? { seat: newest.seat, hit: null } : null;
}

/** The play of a charged tile: always Lightning, whatever its player wears, and never soft. */
export function struckPlay(play: TablePlay, { hit }: Strike): TablePlay {
  const { moment } = play;
  // Only a line tells how many tiles lie there.
  const softest = play.of === undefined ? TRUMP_SLAM : PASS_SLAM;
  const isHard = moment !== null && moment.power >= softest.power;
  return { ...play, effect: LIGHTNING, moment: isHard ? moment : softest, hit: hit === null ? undefined : tileKey(hit.tile) };
}

/** A multiplayer room's table, or a Weekly Cup's. */
export function roomLightning(table: MpGameTableView): LightningFrame {
  const newest = newestTrick(table).at(-1);
  return { revealed: table.revealed ?? [], charged: table.chargedTile, newest: newest === undefined ? null : { seat: newest.gameSeatIndex, tile: newest.tile } };
}

/** A table of Classic Domino or All Fives, against the computer or in a room. */
export function classicLightning(scene: TableScene | FivesScene): LightningFrame {
  const newest = newestLaid(scene);
  return { ...scene.lightning, newest: newest?.seat === undefined ? null : { seat: newest.seat, tile: newest.tile } };
}

/**
 * The open tiles still in their hands as a round of Classic Domino is over. The game then
 * names none, but its table shows them until it lays every hand open.
 */
export const stillHeld = <T extends RevealedTile>(open: readonly T[], hands: readonly (readonly DominoTile[])[]): readonly T[] =>
  open.filter(({ seat, tile }) => hands[seat]?.some((held) => tileEquals(held, tile)));

export const isSameLightning = (a: LightningFrame, b: LightningFrame): boolean =>
  a.revealed.length === b.revealed.length && a.revealed.every((one) => has(b.revealed, one)) && keyOf(a.charged) === keyOf(b.charged);

export const has = (tiles: readonly (RevealedTile | null)[], { tile }: Pick<RevealedTile, "tile">): boolean => tiles.some((one) => one !== null && tileEquals(one.tile, tile));

const keyOf = (tile: DominoTile | undefined): string | undefined => tile && tileKey(tile);
