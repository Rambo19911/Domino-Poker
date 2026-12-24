import { fives, type Pip } from "@domino-poker/core/classic";
import { describe, expect, it } from "vitest";

import { fivesTapOutcome } from "../../lib/classic/tap";
import { bestPoints, placesOf } from "../../lib/fives/choices";
import { shownEnds, sumParts } from "../../lib/fives/scene";
import { tile } from "../classic/fixtures";

/** What a tile of the hand can do at an All Fives table: where it goes, what it makes there, and whether the player is asked. */

const laid = (arm: fives.Arm | null, near: number, far: number): fives.LaidTile => ({ arm, near: near as Pip, far: far as Pip, seat: 1 });

const tap = (side1: number, side2: number, table: readonly fives.LaidTile[]) => {
  const outcome = fivesTapOutcome(fives.legalPlays([tile(side1, side2)], table), table);
  return outcome.kind === "play" ? outcome.play.end : outcome.kind;
};

/** 0-0 is the spinner with its right side free; the left end is a 0 too. */
const BLANK_SPINNER = [laid(null, 1, 0), laid("right", 0, 0), laid("left", 1, 2), laid("left", 2, 0)];

describe("a tap on a tile", () => {
  it("asks between two ways that look alike when only one of them opens the spinner's arms", () => {
    expect(shownEnds(BLANK_SPINNER).map(({ counts }) => counts)).toEqual([0, 0]);
    expect(tap(0, 3, BLANK_SPINNER)).toBe("choose");
  });

  it("plays at once when every way leaves the same ends, as the core lists them first", () => {
    expect(tap(1, 4, [laid(null, 4, 0), laid("right", 0, 3), laid("right", 3, 4)])).toBe("left");
    expect(tap(5, 3, [laid(null, 5, 5)])).toBe("left");
  });

  it("plays the only way, any tile on an empty table, and nothing that fits no end", () => {
    expect(tap(1, 4, [laid(null, 2, 1)])).toBe("right");
    expect(tap(1, 4, [])).toBe("left");
    expect(tap(1, 4, [laid(null, 2, 3)])).toBe("none");
  });
});

describe("placesOf", () => {
  it("gives every end the tile fits, with the sum it makes there and its points", () => {
    expect(placesOf(tile(0, 5), [laid(null, 5, 0)])).toEqual([
      { arm: "left", sum: 0, points: 0 },
      { arm: "right", sum: 10, points: 10 }
    ]);
    expect(placesOf(tile(3, 6), [laid(null, 5, 0)])).toEqual([]);
  });

  it("has no place at the line before the round's first tile", () => {
    expect(placesOf(tile(5, 5), [])).toEqual([]);
  });
});

describe("bestPoints", () => {
  it("is the most the tile can give now", () => {
    expect(bestPoints(tile(0, 5), [laid(null, 5, 0)])).toBe(10);
    expect(bestPoints(tile(0, 3), [laid(null, 5, 0)])).toBe(0);
    expect(bestPoints(tile(3, 6), [laid(null, 5, 0)])).toBe(0);
  });

  it("counts the round's first tile too", () => {
    expect(bestPoints(tile(4, 6), [])).toBe(10);
    expect(bestPoints(tile(4, 5), [])).toBe(0);
  });
});

describe("the numbers at the ends", () => {
  it("are each half's own for a double that lies alone", () => {
    expect(shownEnds([laid(null, 5, 5)])).toEqual([{ arm: "left", counts: 5 }, { arm: "right", counts: 5 }]);
  });

  it("add up to the sum after every tile of whole rounds", () => {
    let tables = 0;
    let loneDoubles = 0;
    for (let seed = 0; seed < 100; seed++) {
      const started = fives.startFivesMatch({ seed: `ends-${seed}`, target: 300 });
      if (!started.ok) throw new Error("no match");
      for (let game = started.state; game.phase.kind === "playing"; tables++) {
        const { hands, turn, laid: before } = game.phase;
        const plays = fives.legalPlays(hands[turn], before);
        const { state } = fives.applyFivesCommand(game, { type: "PLAY", seat: turn, turnId: game.turnId, ...plays[(seed * 7 + tables) % plays.length]! });
        const now = state.phase.kind === "playing" ? state.phase.laid : state.phase.result.laid;
        expect(sumParts(now).reduce((sum, part) => sum + part, 0)).toBe(fives.sumOf(now));
        if (now.length === 1 && now[0]!.near === now[0]!.far) loneDoubles++;
        game = state;
      }
    }
    expect(tables).toBeGreaterThan(1500);
    expect(loneDoubles).toBeGreaterThan(5);
  });
});
