import type { MatchReview } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { packedReviewSchema, packReview, unpackReview } from "../../lib/review/packedReview";
import { playBoth } from "./randomGames";

function review(index: number, length?: number): MatchReview {
  const { single, rounds } = playBoth(index, length);
  return { matchId: `sp-${index}`, rounds, seat: 0, names: ["Marta", "AI 1", "AI 2", "AI 3"], decisions: [...single.decisions], playedRounds: [...single.playedRounds] };
}

/** By way of the text that is stored. */
const stored = (game: MatchReview): string => JSON.stringify(packReview(game));

describe("a review packed for the browser's storage", () => {
  it("opens a game kept before whole rounds were, as far as each was kept", () => {
    const { playedRounds, ...before } = review(3);
    expect(playedRounds).toHaveLength(before.rounds);
    const opened = unpackReview(JSON.parse(JSON.stringify(packReview(before))) as ReturnType<typeof packReview>) as MatchReview;
    expect(opened.decisions).toEqual(before.decisions);
    opened.playedRounds!.forEach(({ round, ownBid, plays }, nth) => {
      expect({ round, ownBid }).toEqual({ round: nth + 1, ownBid: true });
      expect(plays.length).toBeGreaterThanOrEqual(25);
      expect(plays).toEqual(playedRounds![nth]!.plays.slice(0, plays.length));
    });
  });

  it("comes out as it went in, for a hundred random games, with Lightning and with called numbers", () => {
    let [revealed, called] = [0, 0];
    for (let index = 0; index < 100; index += 1) {
      const game = review(index);
      expect(JSON.stringify(unpackReview(packedReviewSchema.parse(JSON.parse(stored(game)))))).toBe(JSON.stringify(game));
      revealed += game.decisions.filter((decision) => decision.revealed.length > 0).length;
      called += game.decisions.filter((decision) => decision.played.declaredNumber !== undefined).length;
    }
    expect(revealed).toBeGreaterThan(50);
    expect(called).toBeGreaterThan(100);
  }, 20_000);

  it("is at most 40 KB for a game of 50 rounds", () => {
    const game = review(0, 50);
    expect(game.decisions).toHaveLength(350);
    const { length } = stored(game);
    expect(length).toBeGreaterThan(1_000);
    expect(length).toBeLessThan(40_000);
    expect(JSON.stringify(unpackReview(JSON.parse(stored(game)) as ReturnType<typeof packReview>))).toBe(JSON.stringify(game));
  });
});
