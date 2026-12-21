import { describe, expect, it } from "vitest";

import { applyClassicCommand, classicBotView, classicPlayerSnapshot, type ClassicState, type Seat } from "../../src/classic";
import { line, pipFlags, playing, tile, tiles } from "./fixtures";

/**
 * Bota skats (03. daļa): tikai tas, ko redz šī vieta. To būvē no spēlētāja skata
 * (`classicPlayerSnapshot`), tāpēc serveris (no stāvokļa) un pārlūks (no `CLASSIC_STATE`)
 * iegūst vienu un to pašu, un pretinieku rokām tipā vietas nav.
 */

const viewOf = (state: ClassicState, seat: Seat) => classicBotView(classicPlayerSnapshot(state, seat));

describe("classicBotView", () => {
  const table = playing({
    hands: ["3-1 2-2 5-5", "0-0 0-1 6-1", "1-1 6-0", "6-6 4-0"],
    line: "3-4 4-6",
    turn: 0,
    passedOn: ["", "", "3 4", ""]
  });

  it("shows the seat to move its own hand, the line, every seat's tile count, who passed on what, and its legal plays", () => {
    expect(viewOf(table, 0)).toEqual({
      seat: 0,
      hand: tiles("3-1 2-2 5-5"),
      line: line("3-4 4-6"),
      handCounts: [3, 3, 2, 2],
      passedOn: [pipFlags(""), pipFlags(""), pipFlags("3 4"), pipFlags("")],
      plays: [{ tile: tile("3-1"), end: "left" }]
    });
  });

  it("is the same whoever of the opponents holds which tile, so a bot cannot tell them apart", () => {
    const swapped = playing({
      hands: ["3-1 2-2 5-5", "1-1 6-0 6-6", "0-0 0-1", "6-1 4-0"],
      line: "3-4 4-6",
      turn: 0,
      passedOn: ["", "", "3 4", ""]
    });
    expect(viewOf(swapped, 0)).toEqual(viewOf(table, 0));
    expect(JSON.stringify(viewOf(table, 0))).not.toContain("hands");
  });

  it("does not exist for a seat whose turn it is not, between rounds, or when the seat has no legal play", () => {
    expect(viewOf(table, 1)).toBeUndefined();
    const last = playing({ hands: ["3-0", "6-6", "4-5", "1-1"], line: "2-3", turn: 0 });
    const over = applyClassicCommand(last, { type: "PLAY", seat: 0, turnId: last.turnId, tile: tile("3-0"), end: "right" }).state;
    expect(over.phase.kind).toBe("roundOver");
    expect(viewOf(over, 0)).toBeUndefined();
    // Stāvoklis, kuru neviena spēle nesasniedz: kārta ir, bet atļauta gājiena nav.
    expect(viewOf(playing({ hands: ["2-2", "5-5", "1-6", "6-6"], line: "3-4", turn: 0 }), 0)).toBeUndefined();
  });
});
