// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { keepSpReview } from "../../lib/review/spReviews";
import { playBoth } from "../review/randomGames";

/** Each test is a browser, or a page of it, of its own. */
const page = async () => {
  vi.resetModules();
  return import("../../lib/mp/newcomer");
};

beforeEach(() => window.localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe("who has never seen the game", () => {
  it("is nobody any more once it is noted, on the next page too", async () => {
    const { isNewcomer, noteRulesKnown } = await page();
    expect(isNewcomer()).toBe(true);
    noteRulesKnown();
    expect(isNewcomer()).toBe(false);
    expect((await page()).isNewcomer()).toBe(false);
  });

  it("is not who has finished a game against the computer here, with an account or without", async () => {
    const { single, rounds } = playBoth(0);
    keepSpReview(
      { finishedAt: 1, placement: 1, review: { matchId: "sp-1", rounds, seat: 0, names: ["Marta", null, null, null], decisions: [...single.decisions], playedRounds: [...single.playedRounds] } },
      "somebody"
    );
    expect((await page()).isNewcomer()).toBe(false);
  });

  it("is remembered by the page when the browser keeps nothing", async () => {
    const { isNewcomer, noteRulesKnown } = await page();
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => { throw new Error("no room"); } });
    noteRulesKnown();
    expect(isNewcomer()).toBe(false);
  });
});
