import { completeTrick, type DominoTile, type GameState } from "@domino-poker/core";

import { playerLoadout, type MpGameTableView, type MpTrickPlay } from "../mp/gameTableView";
import type { TableScene } from "../classic/scene";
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
    looks[seat]?.slam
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
    newest === undefined ? undefined : playerLoadout(table, newest)?.slam
  );
}

/** The trick with the newest tile: with its fourth tile the server has already counted a trick and taken it off the table. */
export const newestTrick = ({ trick, lastCompletedTrick = [] }: MpGameTableView): readonly MpTrickPlay[] => (trick.length === 0 ? lastCompletedTrick : trick);

/** The newest tile of a Classic Domino line; null before one is played, and where nobody here saw it go down. */
export function classicPlay({ view, seats, verdict }: TableScene): TablePlay | null {
  const { line, newest, passing } = view;
  const tile = newest === null ? undefined : line[newest];
  if (newest === null || tile === undefined) return null;
  return {
    effect: tile.seat === undefined ? undefined : seats[tile.seat].person.loadout?.slam,
    moment: classicSlam({ double: tile.left === tile.right, passes: passing !== null, wins: verdict?.kind === "out" }),
    nth: newest + 1,
    of: line.length
  };
}

function playOf(tiles: readonly DominoTile[], table: Omit<PokerTable, "trick">, effect: string | undefined): TablePlay | null {
  const tile = tiles.at(-1);
  return tile === undefined ? null : { effect, moment: slamMoment(tile, { ...table, trick: tiles.slice(0, -1) }), nth: tiles.length };
}
