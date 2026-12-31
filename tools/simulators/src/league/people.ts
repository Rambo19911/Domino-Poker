import { adviseMove, chooseBid, chooseInclusionBid, IsmctsSearcher } from "@domino-poker/ai";
import { buildPlayerView, fromBotMove } from "@domino-poker/analyst/playerView";
import { legalBids, legalMoves, type Chooser, type MultiplayerGameState, type MultiplayerRng } from "@domino-poker/core/multiplayer";

import { pick } from "../random.js";

const viewOf = ({ coreState }: MultiplayerGameState, playerId: string) =>
  buildPlayerView(coreState, coreState.players.findIndex(({ id }) => id === playerId));

/** Plays like this one, but now and then bids one too many or too few, or plays any tile that the rules allow. */
export function withSlips(chooser: Chooser, share: number, rng: MultiplayerRng): Chooser {
  return {
    async bid(state, playerId) {
      const bid = await chooser.bid(state, playerId);
      if (rng() >= share) return bid;
      return pick(rng, legalBids(state, playerId).filter((other) => Math.abs(other - bid) === 1));
    },
    move: (state, playerId) => (rng() < share ? pick(rng, legalMoves(state, playerId)) : chooser.move(state, playerId))
  };
}

/** Thinks like Medium, Hard and Epic, but only so far, and by its own chance. */
export function thinker(samples: number, iterations: number, rng: MultiplayerRng): Chooser {
  return {
    bid: (state, playerId) => chooseInclusionBid(viewOf(state, playerId), rng, { samples }).bid,
    move(state, playerId) {
      const searcher = new IsmctsSearcher(rng, { rewardKind: "inclusion" });
      searcher.sync(viewOf(state, playerId));
      searcher.iterate(iterations);
      return fromBotMove(searcher.bestMove());
    }
  };
}

/** Another way to play well: it is after points, not after its bid, and looks at the bids of the others. */
export function collector(samples: number, iterations: number, rng: MultiplayerRng): Chooser {
  return {
    bid: (state, playerId) => chooseBid(viewOf(state, playerId), rng, { samples }).bid,
    move: (state, playerId) => fromBotMove(adviseMove(viewOf(state, playerId), rng, { iterations }))
  };
}
