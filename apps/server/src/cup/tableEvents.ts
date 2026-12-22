import type { MultiplayerEvent } from "@domino-poker/core/multiplayer";
import type { cup } from "@domino-poker/shared";

/**
 * What a screen at a cup table is told of what the game told: a turn, a bid, a
 * move, a timeout and a trick, each by seat number.
 *
 * The game's events are not sent on. They name players by the game's own ids,
 * and they carry the rooms' bookkeeping of inactivity, which a cup table does
 * not go by: a seat's control is the table's own. A round's result reaches the
 * game's events only with the next deal, and the end of the match with the
 * result, so both are told by the view's `moment` instead.
 *
 * Every event of the game is named below: one added to the game does not reach
 * a screen until somebody decides here that it may.
 */
export function tableEventsOf(
  events: readonly MultiplayerEvent[],
  seatOf: (playerId: string) => cup.SeatNo | undefined
): cup.TableEvent[] {
  return events.flatMap((event) => {
    const told = tableEventOf(event, seatOf);
    return told === undefined ? [] : [told];
  });
}

function tableEventOf(
  event: MultiplayerEvent,
  seatOf: (playerId: string) => cup.SeatNo | undefined
): cup.TableEvent | undefined {
  const at = <T>(playerId: string, tell: (seat: cup.SeatNo) => T): T | undefined => {
    const seat = seatOf(playerId);
    return seat === undefined ? undefined : tell(seat);
  };
  switch (event.type) {
    case "TURN_STARTED":
      return at(event.turn.playerId, (seat) => ({ type: "turn", seat }));
    case "BID_ACCEPTED":
      return at(event.playerId, (seat) => ({ type: "bid", seat, bid: event.bid }));
    case "MOVE_ACCEPTED":
      return at(event.playerId, (seat) => ({
        type: "move",
        seat,
        tile: { side1: event.tile.side1, side2: event.tile.side2 },
        ...(event.declaredNumber !== undefined ? { declaredNumber: event.declaredNumber } : {})
      }));
    case "TURN_TIMEOUT":
      return at(event.playerId, (seat) => ({ type: "timeout", seat }));
    case "TRICK_COMPLETED":
      return at(event.winnerPlayerId, (seat) => ({ type: "trick", seat }));
    // The view beside the move says it (`game.revealed`): a client from before Lightning refuses a message with an event it does not know.
    case "TILE_REVEALED":
    case "ROUND_RESULT":
    case "GAME_OVER":
    case "PLAYER_JOINED":
    case "PLAYER_LEFT":
    case "PLAYER_DISCONNECTED":
    case "PLAYER_RESUMED":
    case "AUTO_PLAY_ENABLED":
    case "AUTO_PLAY_DISABLED":
    case "AUTO_MOVE_FALLBACK":
      return undefined;
  }
}
