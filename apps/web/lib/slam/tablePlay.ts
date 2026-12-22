import { completeTrick, type DominoTile, type GameState } from "@domino-poker/core";

import { playerLoadout, type MpGameTableView } from "../mp/gameTableView";
import type { SeatLooks } from "../seatLooks";
import { slamMoment, type PokerTable } from "./moment";
import type { TablePlay } from "./player";

/** The newest tile on a table against the computer; null before one is played. */
export function spPlay(game: GameState, looks: SeatLooks): TablePlay | null {
  // The table shows a whole trick for a while before it is counted.
  const counted = completeTrick(game);
  const taker = counted === game ? null : (counted.trickWinners.at(-1) ?? null);
  return playOf(
    game.currentTrick.map(({ tile }) => tile),
    { seats: counted.players.map(({ bid, tricksWon }) => ({ bid, taken: tricksWon })), taker },
    looks[game.currentTrick.at(-1)?.playerIndex ?? 0]?.slam
  );
}

/** The newest tile on a multiplayer room's table, or a Weekly Cup's; null before one is played in the round. */
export function roomPlay(table: MpGameTableView): TablePlay | null {
  // With its fourth tile the server has already counted a trick and taken it off the table.
  const whole = table.trick.length === 0;
  const trick = whole ? (table.lastCompletedTrick ?? []) : table.trick;
  const newest = trick.at(-1);
  const seats = [...table.seats].sort((a, b) => a.gameSeatIndex - b.gameSeatIndex).map(({ bid, tricksWon }) => ({ bid, taken: tricksWon }));
  return playOf(
    trick.map(({ tile }) => tile),
    { seats, taker: whole ? (table.lastTrickWinnerSeatIndex ?? null) : null },
    newest === undefined ? undefined : playerLoadout(table, newest)?.slam
  );
}

function playOf(tiles: readonly DominoTile[], table: Omit<PokerTable, "trick">, effect: string | undefined): TablePlay | null {
  const tile = tiles.at(-1);
  return tile === undefined ? null : { effect, moment: slamMoment(tile, { ...table, trick: tiles.slice(0, -1) }), nth: tiles.length };
}
