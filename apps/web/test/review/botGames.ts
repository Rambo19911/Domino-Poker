import { completeTrick, makeBid, playTile, startNextRound, type GameState } from "@domino-poker/core";
import { createSeededRng, shuffleMultiplayerDominoSet } from "@domino-poker/core/multiplayer";
import { adviseMove, chooseInclusionBid, chooseRolloutBid, chooseRolloutMove, IsmctsSearcher } from "@domino-poker/ai";
import { getTile, legalMoves, mulberry32, type GameState as Round, type Move, type PlayerView, type Rng } from "@domino-poker/engine";
import type { MatchReview } from "@domino-poker/shared";

import { buildPlayerView } from "../../lib/bot/botBridge";
import { openEye, startSpTable, stepSpTable, type EyePress, type SpTable } from "../../lib/sp/spTable";

/** Somebody at the table: how they bid and play, knowing only what is in `view`. */
export interface Player {
  bid(view: PlayerView, rng: Rng): number;
  move(view: PlayerView, rng: Rng): Move;
}

const seedOf = (rng: Rng): Rng => mulberry32(rng() * 2 ** 32);
const anyOf = (view: PlayerView, rng: Rng): Move => {
  const legal = legalMoves(view.hand, view.trick);
  return legal[Math.floor(rng() * legal.length)]!;
};

/** Bids and plays anything the rules allow, though no more than 4: nobody bids 7 with any tiles. */
export const RANDOM: Player = { bid: (_view, rng) => Math.floor(rng() * 5), move: anyOf };

/** Plays by a rule of thumb, with no search. */
export const SIMPLE: Player = {
  bid: ({ hand, seat, firstSeat }) => chooseRolloutBid(hand, seat, firstSeat),
  move: (view, rng) => chooseRolloutMove(ownSide(view), rng)
};

export function bot(iterations: number, bidSamples = 200): Player {
  return {
    bid: (view, rng) => chooseInclusionBid(view, seedOf(rng), { samples: bidSamples }).bid,
    move(view, rng) {
      const searcher = new IsmctsSearcher(seedOf(rng), { rewardKind: "inclusion" });
      searcher.sync(view);
      searcher.iterate(iterations);
      return searcher.bestMove();
    }
  };
}

/** The Sage tells what to play; for the bid it has no advice, so it bids as the hardest bot. */
export function sage(iterations: number, bidSamples = 200): Player {
  return { bid: bot(0, bidSamples).bid, move: (view, rng) => adviseMove(view, seedOf(rng), { iterations }) };
}

/** Now and then plays any tile at all. */
export const careless = (player: Player, share: number): Player => ({ ...player, move: (view, rng) => (rng() < share ? anyOf(view, rng) : player.move(view, rng)) });

/** The round as one player sees it: nobody else has any tiles. */
const ownSide = (view: PlayerView): Round => ({ ...view, hands: [0, 1, 2, 3].map((seat) => (seat === view.seat ? view.hand : 0)) as Round["hands"], phase: "PLAYING" });

export interface BotGame {
  /** The same seed deals the same tiles, whoever plays. */
  readonly seed: string;
  readonly rounds: number;
  readonly player: Player;
  /** The three others. */
  readonly opponents?: Player;
  readonly lightning?: boolean;
  /** The player has Crystal Eye: which back they press at each moment. Missing: they have none. */
  readonly eye?: (table: SpTable) => EyePress | null;
}

/** A whole game against the computer, with a bot in the player's place. */
export function playBotGame({ seed, rounds, player, opponents = bot(500), lightning = false, eye }: BotGame): MatchReview {
  const rng = createSeededRng(seed);
  let table: SpTable = startSpTable({ numberOfRounds: rounds, rng }, { lightning, eye: eye !== undefined });
  while (table.game.phase !== "gameEnd") {
    const press = eye?.(table) ?? null;
    if (press !== null) table = openEye(table, press);
    table = stepSpTable(table, next(table.game));
  }
  return { matchId: seed, rounds, seat: 0, names: ["You", null, null, null], decisions: [...table.decisions], playedRounds: [...table.playedRounds] };

  function next(game: GameState): GameState {
    if (game.phase === "roundEnd") return startNextRound(game, shuffleMultiplayerDominoSet(`${seed}:round:${game.currentRound + 1}`));
    if (game.currentTrick.length === 4) return completeTrick(game);
    const seat = game.currentPlayerIndex;
    const view = buildPlayerView(game, seat);
    const who = seat === 0 ? player : opponents;
    if (game.phase === "bidding") return makeBid(game, who.bid(view, rng));
    const { tile, calledPip } = who.move(view, rng);
    const { a: side1, b: side2 } = getTile(tile);
    return playTile(game, { side1, side2 }, calledPip === -1 ? undefined : calledPip).state;
  }
}
