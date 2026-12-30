import { EFFORT, judgeBid, judgeMove } from "@domino-poker/analyst/reviewEngine";
import { describe, expect, it } from "vitest";

import { analyseGame, choicesOf } from "../../lib/review/gameAnalysis";
import { bot, playBotGame } from "./botGames";

/** Less thought than a player's own game gets. */
const LIGHT = { ...EFFORT, quick: 600 };

describe("a whole game", () => {
  // The bot plays and the review searches: some seconds, and more on a busy computer.
  it("comes out the same every time, and is put together from its parts", { timeout: 60_000 }, () => {
    const review = playBotGame({ seed: "quick", rounds: 2, player: bot(4000) });
    const look = () => {
      const choices = choicesOf(review);
      return {
        bids: choices.flatMap((one) => (one.kind === "bid" ? [judgeBid(review, one.round, "quick", LIGHT)] : [])),
        moves: choices.flatMap((one) => (one.kind === "move" ? [judgeMove(review, one.index, "quick", LIGHT)] : []))
      };
    };
    const findings = look();
    expect(look()).toEqual(findings);
    const game = analyseGame(review, findings);
    expect(game.rounds.map(({ round, moves }) => [round, moves.length])).toEqual([[1, 7], [2, 7]]);
    expect(game.lostInMoves).toBeCloseTo(findings.moves.reduce((sum, { loss }) => sum + loss, 0));
    expect(game.lostInBids).toBeCloseTo(findings.bids.reduce((sum, { loss }) => sum + loss, 0));
  });
});
