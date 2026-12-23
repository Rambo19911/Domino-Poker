import { completeTrick, makeBid, playTile, startNextRound, type GameState } from "@domino-poker/core";
import { createSeededRng, shuffleMultiplayerDominoSet } from "@domino-poker/core/multiplayer";
import { chooseInclusionBid, IsmctsSearcher } from "@domino-poker/ai";
import { getTile, legalMoves, mulberry32, type Move, type PlayerView } from "@domino-poker/engine";
import type { MatchReview } from "@domino-poker/shared";

import { buildPlayerView } from "../../lib/bot/botBridge";
import { startSpTable, stepSpTable, type SpTable } from "../../lib/sp/spTable";

export interface BotGame {
  readonly seed: string;
  readonly rounds: number;
  /** How hard the player thinks about a tile. `opponents`: the three others. */
  readonly iterations: number;
  readonly opponents?: number;
  /** How often the player plays any tile at all instead, 0 to 1. */
  readonly careless?: number;
  readonly lightning?: boolean;
}

/** A whole game against the computer, with a bot in the player's place. */
export function playBotGame({ seed, rounds, iterations, opponents = 500, careless = 0, lightning = false }: BotGame): MatchReview {
  const rng = createSeededRng(seed);
  let table: SpTable = startSpTable({ numberOfRounds: rounds, rng }, lightning);
  while (table.game.phase !== "gameEnd") table = stepSpTable(table, next(table.game));
  return { matchId: seed, rounds, seat: 0, names: ["You", null, null, null], decisions: [...table.decisions] };

  function next(game: GameState): GameState {
    if (game.phase === "roundEnd") return startNextRound(game, shuffleMultiplayerDominoSet(`${seed}:round:${game.currentRound + 1}`));
    if (game.currentTrick.length === 4) return completeTrick(game);
    const seat = game.currentPlayerIndex;
    const view = buildPlayerView(game, seat);
    if (game.phase === "bidding") return makeBid(game, chooseInclusionBid(view, mulberry32(rng() * 2 ** 32), { samples: 200 }).bid);
    const { tile, calledPip } = seat === 0 && rng() < careless ? anyMove(view) : botMove(view, seat === 0 ? iterations : opponents);
    const { a: side1, b: side2 } = getTile(tile);
    return playTile(game, { side1, side2 }, calledPip === -1 ? undefined : calledPip).state;
  }

  function anyMove(view: PlayerView): Move {
    const legal = legalMoves(view.hand, view.trick);
    return legal[Math.floor(rng() * legal.length)]!;
  }

  function botMove(view: PlayerView, times: number): Move {
    const searcher = new IsmctsSearcher(mulberry32(rng() * 2 ** 32), { rewardKind: "inclusion" });
    searcher.sync(view);
    searcher.iterate(times);
    return searcher.bestMove();
  }
}
