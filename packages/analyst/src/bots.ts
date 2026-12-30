import { chooseInclusionBid, createBehaviorReward, IsmctsSearcher, type BotBehaviorConfig } from "@domino-poker/ai";
import type { Chooser, MultiplayerGameState } from "@domino-poker/core/multiplayer";
import { mulberry32, type Move, type PlayerView } from "@domino-poker/engine";

import { BOT_DIFFICULTIES, type BotDifficulty } from "./difficulty.ts";
import { buildPlayerView, fromBotMove, seedFor } from "./playerView.ts";

/**
 * Medium, Hard and Epic, for the page and for the server. Heavy: only a worker, a process that computes and the tests take
 * it in. How long they think is a number of rounds played out, never a time, and their chance comes from the position:
 * the same view gives the same choice again, on a slow computer as on a fast one.
 *
 * Node and a browser may still differ: the search uses `Math.log`, whose last bit JavaScript leaves to the engine, and
 * between two equally good tiles that is enough (Node 26 and Chrome 159: 4 tiles of 100, no bid). What has to be the same
 * for everybody is worked out in one place.
 */

/** The bid, or the tile: what is due. */
export type BotChoice = { readonly bid: number; readonly move?: never } | { readonly bid?: never; readonly move: Move };

/** A boss does not only play for its own bid: whom it hunts, and how. */
export type Hunt = Omit<BotBehaviorConfig, "botSeat">;

/** What a bot of that level does with what the player whose turn it is knows. */
export function decideAsBot(view: PlayerView, level: BotDifficulty, hunt?: Hunt): BotChoice {
  if (view.bids[view.seat] === -1) return { bid: bidOf(view, level) };
  const { searcher, blocks } = searchFor(view, level, hunt);
  searcher.iterate(blocks * BLOCK);
  return { move: searcher.bestMove() };
}

/**
 * The same bot in a seat of `playToEnd`. Of the state it looks at what its own player knows.
 *
 * It thinks about a tile in blocks of half a millisecond or so and waits for `pause` after each: there the thread hears its
 * messages, and a pause that fails ends the search. In Node that is `() => setImmediate(undefined, { signal })`, from
 * `node:timers/promises`. A bid is worked out in one go.
 */
export function botChooser(level: BotDifficulty, pause: () => unknown = () => undefined): Chooser {
  return {
    bid: (state, playerId) => bidOf(viewOf(state, playerId), level),
    async move(state, playerId) {
      const { searcher, blocks } = searchFor(viewOf(state, playerId), level);
      for (let block = 0; block < blocks; block += 1) {
        searcher.iterate(BLOCK);
        await pause();
      }
      return fromBotMove(searcher.bestMove());
    }
  };
}

const viewOf = ({ coreState }: MultiplayerGameState, playerId: string): PlayerView =>
  buildPlayerView(coreState, coreState.players.findIndex(({ id }) => id === playerId));

const bidOf = (view: PlayerView, level: BotDifficulty): number =>
  chooseInclusionBid(view, mulberry32(seedFor(view)), { samples: BOT_DIFFICULTIES[level].bidSamples }).bid;

/** Rounds played out between two pauses. A level's number is rounded up to whole blocks. */
const BLOCK = 64;

function searchFor(view: PlayerView, level: BotDifficulty, hunt?: Hunt) {
  const aim = hunt === undefined ? { rewardKind: "inclusion" as const } : { reward: createBehaviorReward({ ...hunt, botSeat: view.seat }) };
  const searcher = new IsmctsSearcher(mulberry32(seedFor(view)), aim);
  searcher.sync(view);
  return { searcher, blocks: Math.ceil(BOT_DIFFICULTIES[level].moveIterations / BLOCK) };
}
