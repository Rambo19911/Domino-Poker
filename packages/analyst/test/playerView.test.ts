import { completeTrick, createNewGame, makeBid, playTile, type GameState } from "@domino-poker/core";
import { applyBid, applyMove, createGameState, createPlayerView, getTile, isTrump, legalMoves, mulberry32, TILE_COUNT, type Move, type Seat, type SeatTuple } from "@domino-poker/engine";
import { describe, expect, it } from "vitest";

import { buildPlayerView, fromBotMove, handToMask, toBotMove } from "../src/playerView.ts";

const SEATS = [0, 1, 2, 3] as const;

const played = (game: GameState, { tile, calledPip }: Move): GameState => {
  const { a: side1, b: side2 } = getTile(tile);
  const { state } = playTile(game, { side1, side2 }, calledPip === -1 ? undefined : calledPip);
  return state.currentTrick.length === 4 ? completeTrick(state) : state;
};

describe("what a player knows of a game", () => {
  it("is what the bots' own engine tells of the same round, at every moment and from every seat", () => {
    for (let seed = 1; seed <= 20; seed += 1) {
      const rng = mulberry32(seed);
      let game = createNewGame({ numberOfRounds: 1, rng });
      const lead = game.dealerIndex as Seat;
      let round = createGameState(game.players.map(({ hand }) => handToMask(hand)) as SeatTuple<number>, lead);

      const bids: SeatTuple<number> = [-1, -1, -1, -1];
      while (game.phase === "bidding") {
        for (const seat of SEATS) {
          const { trick, ...known } = createPlayerView(round, seat);
          expect(buildPlayerView(game, seat)).toEqual({ ...known, bids, trick: { ...trick, leader: game.currentPlayerIndex } });
        }
        const bid = Math.floor(rng() * 4);
        bids[game.currentPlayerIndex as Seat] = bid;
        game = makeBid(game, bid);
      }
      // The engine hears the bids from the one who leads on; who leads bids last in the game.
      for (const nth of SEATS) round = applyBid(round, ((lead + nth) % 4) as Seat, bids[((lead + nth) % 4) as Seat]);

      while (game.phase === "playing") {
        for (const seat of SEATS) expect(buildPlayerView(game, seat)).toEqual(createPlayerView(round, seat));
        const { hand, trick } = buildPlayerView(game, game.currentPlayerIndex);
        const legal = legalMoves(hand, trick);
        const move = legal[Math.floor(rng() * legal.length)]!;
        [game, round] = [played(game, move), applyMove(round, move)];
      }
      expect(round.history).toHaveLength(28);
    }
  });

  it("has every tile and the number it was called by as the bots write them, and back", () => {
    for (let nth = 0; nth < TILE_COUNT; nth += 1) {
      const { a: side1, b: side2 } = getTile(nth);
      const tile = { side1, side2 };
      expect(fromBotMove(toBotMove({ tile, playerIndex: 0 }, false))).toEqual({ tile });
      if (isTrump(nth)) expect(fromBotMove(toBotMove({ tile, playerIndex: 0 }, true))).toEqual({ tile });
      else for (const declaredNumber of [side1, side2]) expect(fromBotMove(toBotMove({ tile, playerIndex: 0, declaredNumber }, true))).toEqual({ tile, declaredNumber });
    }
  });

  it("is asked for a seat somebody sits at", () => {
    expect(() => buildPlayerView(createNewGame({ numberOfRounds: 1, rng: mulberry32(1) }), 4)).toThrow("no player at seat 4");
  });
});
