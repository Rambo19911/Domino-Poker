import type { ReviewDecision } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { assemblePlayerView } from "../../lib/bot/playerView";
import { playBoth } from "./randomGames";

/** A game's tricks as the bot reads them, told by a decision alone. */
function tricksOf({ table }: ReviewDecision, currentPlayerIndex: number) {
  const plays = table.map(({ seat, ...play }) => ({ playerIndex: seat, ...play }));
  const over = Math.floor(plays.length / 4);
  return { completedTricks: Array.from({ length: over }, (_none, trick) => plays.slice(trick * 4, trick * 4 + 4)), currentTrick: plays.slice(over * 4), currentPlayerIndex };
}

describe("a game against the computer and one on the server", () => {
  it("give the very same decisions for the same tiles, in a hundred random games, half of them with Lightning", () => {
    let revealed = 0;
    for (let index = 0; index < 100; index += 1) {
      const { single, server, serverRounds, rounds } = playBoth(index);
      expect(single.decisions).toHaveLength(rounds * 7);
      expect(JSON.stringify(single.decisions)).toBe(JSON.stringify(server));
      expect(single.playedRounds).toEqual(serverRounds);
      expect(serverRounds).toHaveLength(rounds);
      revealed += server.filter((decision) => decision.revealed.length > 0).length;
    }
    expect(revealed).toBeGreaterThan(50);
  }, 20_000);

  it("hold all that the bot needs to look at a move again: who played what, in which trick, and so who did not follow", () => {
    for (const index of [0, 1, 2, 5]) {
      const { single, before } = playBoth(index);
      single.decisions.forEach((decision, nth) => {
        const game = before[nth]!;
        const [bids, taken] = [game.players.map(({ bid }) => bid), game.players.map(({ tricksWon }) => tricksWon)] as unknown as [ReviewDecision["bids"], ReviewDecision["bids"]];
        const there = assemblePlayerView({ seat: 0, hand: game.players[0]!.hand, bids, taken, dealerIndex: game.dealerIndex, trickSource: game });
        const told = assemblePlayerView({ seat: 0, hand: decision.hand, bids: decision.bids, taken: decision.tricksWon, dealerIndex: decision.table[0]?.seat ?? 0, trickSource: tricksOf(decision, 0) });
        expect(told).toEqual(there);
      });
    }
  });
});
