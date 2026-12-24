import { describe, expect, it } from "vitest";

import type { fives, Pip } from "@domino-poker/core/classic";

import type { TableView } from "../../lib/classic/scene";
import { endsWords, fivesEndsWords, roundWords, verdictWords, type SeatNames } from "../../lib/classic/tableWords";
import { classicTexts } from "../../lib/classic/texts";
import { fivesTexts } from "../../lib/fives/texts";

/** The table's words, in English and Latvian, as the player reads them. */

const en = classicTexts("en");
const lv = classicTexts("lv");
const view = (part: Partial<TableView>): TableView =>
  ({ line: [], first: 0, last: null, hands: [[], [], [], []], open: false, turn: 0, passing: null, ends: null, ...part }) as TableView;

const you: SeatNames = { names: ["You", "AI 1", "AI 2", "AI 3"], self: true };
const tu: SeatNames = { names: ["Tu", "AI 1", "AI 2", "AI 3"], self: true };
/** A spectator's table: nobody is "you". */
const watched: SeatNames = { names: ["Anna", "Ben", "AI 3", "Cleo"], self: false };

describe("verdictWords", () => {
  it("writes a bot going out, with the gain as an addition", () => {
    expect(verdictWords({ kind: "out", winner: 2, gain: 34, pips: [12, 9, 0, 13], addends: [12, 9, 13] }, en, "en", you)).toEqual({
      title: "AI 2 went out",
      reason: null,
      sum: "12 + 9 + 13 = 34"
    });
  });

  it("writes the player going out", () => {
    expect(verdictWords({ kind: "out", winner: 0, gain: 5, pips: [0, 1, 2, 2], addends: [1, 2, 2] }, lv, "lv", tu).title).toBe("Tu izgāji");
  });

  it("writes why a blocked round went to the lowest hand", () => {
    expect(verdictWords({ kind: "blocked", winner: 2, gain: 30, pips: [10, 8, 6, 12], addends: [10, 8, 12] }, en, "en", you)).toEqual({
      title: "Blocked",
      reason: "Nobody can play. Lowest hand wins: AI 2 with 6.",
      sum: "10 + 8 + 12 = 30"
    });
    expect(verdictWords({ kind: "blocked", winner: 0, gain: 30, pips: [6, 8, 10, 12], addends: [8, 10, 12] }, en, "en", you).reason).toBe(
      "Nobody can play. Lowest hand wins: you, with 6."
    );
  });

  it("names who shared the lowest hand when nobody won", () => {
    expect(verdictWords({ kind: "blockedTie", pips: [12, 9, 15, 9], tied: [1, 3], lowest: 9 }, en, "en", you)).toEqual({
      title: "Blocked",
      reason: "Nobody can play. Lowest hand is shared: AI 1 and AI 3 with 9. No points this round.",
      sum: null
    });
    expect(verdictWords({ kind: "blockedTie", pips: [9, 9, 15, 9], tied: [0, 1, 3], lowest: 9 }, lv, "lv", tu).reason).toBe(
      "Neviens nevar likt. Mazākā roka ir vairākiem: Tu, AI 1 un AI 3 ar 9. Šajā raundā punktu nav."
    );
  });
});

describe("endsWords", () => {
  it("says which numbers to play while the round goes on", () => {
    expect(endsWords(view({ ends: { left: 3, right: 5 } }), en)).toBe("Play a 3 or a 5");
    expect(endsWords(view({ ends: { left: 4, right: 4 } }), en)).toBe("Both ends are 4");
  });

  it("says any tile starts an empty line, and nothing once the hands are open", () => {
    expect(endsWords(view({}), en)).toBe("Any tile starts the line");
    expect(endsWords(view({ open: true }), en)).toBeNull();
  });
});

describe("fivesEndsWords", () => {
  const laid = (arm: fives.Arm | null, near: number, far: number): fives.LaidTile => ({ arm, near: near as Pip, far: far as Pip, seat: 1 });
  const words = (tiles: readonly fives.LaidTile[], open = false) => fivesEndsWords({ laid: tiles, open }, fivesTexts("en"));

  it("says what the open ends make, as the table writes it", () => {
    expect(words([laid(null, 5, 5)])).toBe("The open ends make 10: 5 + 5");
    expect(words([laid(null, 5, 5), laid("left", 5, 1), laid("right", 5, 4), laid("up", 5, 0)])).toBe("The open ends make 5: 1 + 4 + 0");
  });

  it("says any tile starts an empty table, and nothing once the hands are open", () => {
    expect(words([])).toBe("Any tile starts");
    expect(words([], true)).toBeNull();
    expect(words([laid(null, 5, 5)], true)).toBeNull();
  });
});

describe("roundWords", () => {
  it("writes each kind of finished round", () => {
    expect(roundWords({ round: 1, kind: "out", winner: 2, gain: 28 }, en, you)).toBe("AI 2 went out");
    expect(roundWords({ round: 1, kind: "out", winner: 0, gain: 28 }, en, you)).toBe("You went out");
    expect(roundWords({ round: 2, kind: "blocked", winner: 1, gain: 20 }, en, you)).toBe("Blocked: AI 1's hand was lowest");
    expect(roundWords({ round: 2, kind: "blocked", winner: 0, gain: 20 }, en, you)).toBe("Blocked: your hand was lowest");
    expect(roundWords({ round: 3, kind: "blockedTie" }, en, you)).toBe("Blocked: no winner");
  });

  it("never says you to a spectator, whose bottom seat is someone else's", () => {
    expect(roundWords({ round: 1, kind: "out", winner: 0, gain: 10 }, en, watched)).toBe("Anna went out");
    expect(verdictWords({ kind: "blocked", winner: 0, gain: 30, pips: [6, 8, 10, 12], addends: [8, 10, 12] }, en, "en", watched).reason).toBe(
      "Nobody can play. Lowest hand wins: Anna with 6."
    );
  });
});
