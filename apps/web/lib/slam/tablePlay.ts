import { completeTrick, type DominoTile, type GameState } from "@domino-poker/core";
import type { Seat, Tile } from "@domino-poker/core/classic";
import type { PublicLoadout } from "@domino-poker/shared";

import { toneOf } from "../audio/bonusSounds";
import { playerLoadout, type MpGameTableView, type MpTrickPlay } from "../mp/gameTableView";
import type { TableScene } from "../classic/scene";
import { isFives, type FivesScene } from "../fives/scene";
import type { SeatLooks } from "../seatLooks";
import { HUMAN_SEAT } from "../sp/spTable";
import { classicSlam, slamMoment, type PokerTable } from "./moment";
import type { TablePlay } from "./player";

/** The newest tile on a table against the computer; null before one is played. `botsSlamFrom`: a bot's tile that comes down with less power is a plain one. */
export function spPlay(game: GameState, looks: SeatLooks, botsSlamFrom = 0): TablePlay | null {
  // The table shows a whole trick for a while before it is counted.
  const counted = completeTrick(game);
  const taker = counted === game ? null : (counted.trickWinners.at(-1) ?? null);
  const seat = game.currentTrick.at(-1)?.playerIndex ?? HUMAN_SEAT;
  const play = playOf(
    game.currentTrick.map(({ tile }) => tile),
    { seats: counted.players.map(({ bid, tricksWon }) => ({ bid, taken: tricksWon })), taker },
    looks[seat]
  );
  const isTooSoft = seat !== HUMAN_SEAT && (play?.moment?.power ?? 0) < botsSlamFrom;
  return play !== null && isTooSoft ? { ...play, moment: null } : play;
}

/** The newest tile on a multiplayer room's table, or a Weekly Cup's; null before one is played in the round. */
export function roomPlay(table: MpGameTableView): TablePlay | null {
  const whole = table.trick.length === 0;
  const trick = newestTrick(table);
  const newest = trick.at(-1);
  const seats = [...table.seats].sort((a, b) => a.gameSeatIndex - b.gameSeatIndex).map(({ bid, tricksWon }) => ({ bid, taken: tricksWon }));
  return playOf(
    trick.map(({ tile }) => tile),
    { seats, taker: whole ? (table.lastTrickWinnerSeatIndex ?? null) : null },
    newest === undefined ? undefined : playerLoadout(table, newest)
  );
}

/** The trick with the newest tile: with its fourth tile the server has already counted a trick and taken it off the table. */
export const newestTrick = ({ trick, lastCompletedTrick = [] }: MpGameTableView): readonly MpTrickPlay[] => (trick.length === 0 ? lastCompletedTrick : trick);

/** The newest tile of a table of Classic Domino or All Fives; null before one is played, and where nobody here saw it go down. */
export function classicPlay(scene: TableScene | FivesScene): TablePlay | null {
  const { view, seats, verdict } = scene;
  const newest = newestLaid(scene);
  if (newest === null) return null;
  const { tile, seat, nth, of } = newest;
  const look = seat === undefined ? undefined : seats[seat].person.loadout;
  return {
    effect: look?.slam,
    tone: toneOf(tile, look?.material),
    moment: classicSlam({ double: tile.side1 === tile.side2, passes: view.passing !== null, wins: verdict?.kind === "out" || verdict?.kind === "target" }),
    nth,
    of
  };
}

/** A tile on the table and where it stands among them, as the page has them: Classic's from the line's left end, those of All Fives in the order they came. */
interface LaidNewest {
  readonly tile: Tile;
  /** Missing where a server does not say whose it is. */
  readonly seat: Seat | undefined;
  /** From 1. */
  readonly nth: number;
  readonly of: number;
}

export function newestLaid(scene: TableScene | FivesScene): LaidNewest | null {
  if (isFives(scene)) {
    const { laid } = scene.view;
    const tile = laid.at(-1);
    return tile === undefined ? null : { tile: { side1: tile.near, side2: tile.far }, seat: tile.seat, nth: laid.length, of: laid.length };
  }
  const { line, newest } = scene.view;
  const tile = newest === null ? undefined : line[newest];
  return newest === null || tile === undefined ? null : { tile: { side1: tile.left, side2: tile.right }, seat: tile.seat, nth: newest + 1, of: line.length };
}

/** `look`: of who has put the last of `tiles` down. */
function playOf(tiles: readonly DominoTile[], table: Omit<PokerTable, "trick">, look: PublicLoadout | undefined): TablePlay | null {
  const tile = tiles.at(-1);
  return tile === undefined ? null : { effect: look?.slam, tone: toneOf(tile, look?.material), moment: slamMoment(tile, { ...table, trick: tiles.slice(0, -1) }), nth: tiles.length };
}
