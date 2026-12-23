import type { MatchReview } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { REVIEW, reviewMove } from "../../lib/review/reviewEngine";
import { summarize, type ReviewedMove, type ReviewOutcome } from "../../lib/review/reviewedMove";
import { playBotGame } from "./botGames";
import { OBVIOUS_MISTAKES, reviewOf } from "./obviousMistakes";

/**
 * How good the review of a game is, over whole games: minutes of work, so only when asked for.
 * `REVIEW_QUALITY=1 npx vitest run test/review/reviewQuality.test.ts`, with `-t` for one part.
 * Run it after a change to the bot's search or to the numbers in `REVIEW`; it prints what it measured.
 */
const MINUTES = 60_000;

const look = (review: MatchReview, search = REVIEW): ReviewOutcome[] => review.decisions.map((_decision, index) => reviewMove(review, index, search));
const mistakesOf = (outcomes: readonly ReviewOutcome[]) => outcomes.filter((outcome): outcome is ReviewedMove => "gap" in outcome && outcome.mistake !== null);
/** Someone who thinks a little and now and then plays any tile at all. Every other game has Lightning. */
const careless = (nth: number, rounds = 7): MatchReview => playBotGame({ seed: `careless-${nth}`, rounds, iterations: 300, careless: 0.25, lightning: nth % 2 === 0 });
const anotherSeed = (review: MatchReview): MatchReview => ({ ...review, matchId: `${review.matchId}-again` });
const say = (text: string): void => void process.stdout.write(`${text}\n`);

describe.skipIf(process.env.REVIEW_QUALITY === undefined)("the review of whole games", () => {
  it("finds every obvious mistake", () => {
    const missed = OBVIOUS_MISTAKES.filter((position) => mistakesOf(look(reviewOf(position)).slice(-1)).length === 0);
    say(`obvious mistakes: ${OBVIOUS_MISTAKES.length - missed.length} of ${OBVIOUS_MISTAKES.length} found`);
    expect(missed).toEqual([]);
  }, 5 * MINUTES);

  it("calls at most 3 % of 200 tiles the medium bot chose a mistake", () => {
    let [reviewed, mistakes] = [0, 0];
    for (let nth = 0; reviewed < 200; nth += 1) {
      const summary = summarize(look(playBotGame({ seed: `medium-${nth}`, rounds: 7, iterations: 8000, lightning: nth % 2 === 0 })));
      reviewed += summary.reviewed;
      mistakes += summary.mistakes;
      if (summary.mistakes > 0) say(`  ${summary.worst.map(({ index, gap }) => `#${index} ${gap.toFixed(3)}`).join(", ")}`);
    }
    say(`the bot's own tiles: ${mistakes} of ${reviewed} called a mistake`);
    expect(mistakes / reviewed).toBeLessThanOrEqual(0.03);
  }, 20 * MINUTES);

  it("names the same biggest mistake again from another seed in 9 games of 10", () => {
    const games = Array.from({ length: 20 }, (_none, nth) => {
      const review = careless(nth);
      const [one, other] = [mistakesOf(look(review)), mistakesOf(look(anotherSeed(review)))].map((mistakes) => mistakes.sort((left, right) => right.gap - left.gap));
      say(`  ${review.matchId}: ${[one!, other!].map((mistakes) => mistakes.map(({ index, gap }) => `#${index} ${gap.toFixed(3)}`).join(", ") || "clean").join(" | ")}`);
      return [one![0]?.index, other![0]?.index];
    });
    const same = games.filter(([one, other]) => one === other).length;
    const clean = games.filter(([one, other]) => one === undefined && other === undefined).length;
    say(`the same biggest mistake: ${same} of ${games.length}, ${clean} of them clean both times`);
    expect(same / games.length).toBeGreaterThanOrEqual(0.9);
  }, 20 * MINUTES);

  it("stands by its mistakes after five times the thought, and misses few by its first look", () => {
    let [found, held, missed] = [0, 0, 0];
    for (let nth = 0; nth < 6; nth += 1) {
      const review = careless(nth);
      const mistakes = mistakesOf(look(review));
      const deep = anotherSeed(review);
      for (const { index, gap } of mistakes) {
        const again = reviewMove(deep, index, { ...REVIEW, doubt: -1, full: 5 * REVIEW.full }) as ReviewedMove;
        say(`  ${review.matchId} #${index}: ${gap.toFixed(3)}, deeper ${again.gap.toFixed(3)}`);
        held += again.gap > 0.04 ? 1 : 0;
      }
      found += mistakes.length;
      const thorough = mistakesOf(look(review, { ...REVIEW, doubt: -1, contenders: 99 }));
      missed += thorough.filter(({ index }) => !mistakes.some((mistake) => mistake.index === index)).length;
    }
    say(`mistakes: ${found}, still so after five times the thought: ${held}, missed by the first look: ${missed}`);
    expect(held / found).toBeGreaterThanOrEqual(0.95);
    expect(missed / found).toBeLessThanOrEqual(0.05);
  }, 40 * MINUTES);

  it.each([7, 50])("takes at most three minutes for %i rounds", (rounds) => {
    const review = careless(100, rounds);
    const from = Date.now();
    const { reviewed, mistakes, forced, decided } = summarize(look(review));
    const seconds = (Date.now() - from) / 1000;
    say(`${rounds} rounds: ${seconds.toFixed(1)} s for ${reviewed} tiles looked at, ${forced} forced, ${decided} decided; ${mistakes} mistakes`);
    expect(seconds).toBeLessThan(180);
  }, 20 * MINUTES);
});
