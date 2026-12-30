import type { MatchReview } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { EXAMPLE_GAME, exampleReview } from "../../lib/review/exampleReview";
import { packedReviewSchema, packReview, unpackReview } from "../../lib/review/packedReview";
import { playBoth } from "./randomGames";

function review(index: number, length?: number, hasEye = false): MatchReview {
  const { single, rounds } = playBoth(index, length, hasEye);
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

  it("comes out to the letter with Crystal Eye too: each opened tile, when, and in which choices the player knew it", () => {
    let together = 0;
    for (let index = 0; index < 100; index += 1) {
      const game = review(index, undefined, true);
      const packed = packedReviewSchema.parse(JSON.parse(stored(game)));
      expect(JSON.stringify(unpackReview(packed))).toBe(JSON.stringify(game));
      // A tile stands in one place: among Lightning's, or among those of the Eye.
      const namesIn = (tiles: string | undefined) => (tiles ?? "").split(" ").filter(Boolean).map((one) => one.split(":")[1]);
      for (const { eyeTiles, revealed } of packed.rounds) {
        expect(namesIn(eyeTiles)).toHaveLength(1);
        expect(namesIn(revealed)).not.toContain(namesIn(eyeTiles)[0]);
        if (revealed !== undefined) together += 1;
      }
    }
    expect(together).toBeGreaterThan(20);
  }, 20_000);

  it("is written as ever without Crystal Eye: an older version reads it", () => {
    expect(JSON.stringify(packReview(exampleReview()))).toBe(JSON.stringify(EXAMPLE_GAME));
    for (let index = 0; index < 20; index += 1) expect(stored(review(index))).not.toMatch(/eye/iu);
  });

  it("is refused where what it says of the Eye has another form", () => {
    const packed = packReview(review(1, 1, true));
    const [round] = packed.rounds as [(typeof packed.rounds)[number]];
    const isRead = (eyeTiles: unknown) => packedReviewSchema.safeParse({ ...packed, rounds: [{ ...round, eyeTiles }] }).success;
    for (const good of ["bid:324", "0:324", "27:166", "bid:324 5:106"]) expect(isRead(good), good).toBe(true);
    for (const bad of ["", "324", ":324", "bids:324", "bid:424", "bid:327", "bid:32", "bid:3244", "123:324", "-1:324", "bid:324,5:106", "bid:324 ", 324, null]) expect(isRead(bad), String(bad)).toBe(false);
  });

  it("is at most 40 KB for a game of 50 rounds", () => {
    const game = review(0, 50);
    expect(game.decisions).toHaveLength(350);
    const { length } = stored(game);
    expect(length).toBeGreaterThan(1_000);
    expect(length).toBeLessThan(40_000);
    expect(JSON.stringify(unpackReview(JSON.parse(stored(game)) as ReturnType<typeof packReview>))).toBe(JSON.stringify(game));
  });
});
