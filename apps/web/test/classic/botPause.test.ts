import { CLASSIC_CONFIG, type MatchState } from "@domino-poker/core/classic";
import { LIGHTNING_SHOWN_MS } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { spStep, type SpMatch } from "../../lib/classic/spMatch";
import { BOT_PAUSE_MS, botPause } from "../../lib/classic/useClassicSp";
import { fivesToPlay, humanToPlay, tile } from "./fixtures";

/** How long a bot waits after a tile: in All Fives the points it scored are looked at first. */

const after = (match: SpMatch<MatchState>, side1: number, side2: number) => spStep(match, { type: "tap", tile: tile(side1, side2) });

describe("the pause of the next bot", () => {
  it("is as long as the points are shown after a tile that scored, and the usual one after a tile that did not", () => {
    expect(botPause(after(fivesToPlay(), 0, 3))).toBe(1_400);
    expect(botPause(after(fivesToPlay(), 5, 6))).toBe(800);
  });

  it("is the usual one once a pass has been shown for as long: the points are gone by then", () => {
    // Nobody but AI 2 can play after 0-3.
    const passing = after(fivesToPlay({ hands: [[tile(0, 3), tile(2, 2)], [tile(6, 1)], [tile(5, 4)], [tile(6, 6)]] }), 0, 3);
    expect(passing.beat).toEqual({ kind: "pass", seats: [1] });
    expect(CLASSIC_CONFIG.passPauseMs).toBeGreaterThanOrEqual(1_400);
    expect(botPause(spStep(passing, { type: "passShown" }))).toBe(800);
  });

  it("is still the longer one where the tile turned another up too", () => {
    expect(botPause({ ...after(fivesToPlay(), 0, 3), sinceStrikeMs: 0 })).toBe(Math.max(1_400, LIGHTNING_SHOWN_MS));
  });

  it("is the usual one in a new round, and in Classic Domino whatever the ends add up to", () => {
    const { game } = fivesToPlay();
    if (game.phase.kind !== "playing") throw new Error("playing");
    expect(botPause({ ...fivesToPlay(), game: { ...game, phase: { ...game.phase, laid: [], turn: 1 } } })).toBe(BOT_PAUSE_MS);
    expect(botPause(after(humanToPlay(), 0, 3))).toBe(800);
  });
});
