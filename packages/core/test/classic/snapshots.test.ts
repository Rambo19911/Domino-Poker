import { describe, expect, it } from "vitest";

import { applyClassicCommand, classicPlayerSnapshot, startClassicMatch } from "../../src/classic";
import { line, pipFlags, playing, tile, tiles } from "./fixtures";

/**
 * Ko redz viens spēlētājs (`CLASSIC_STATE`): sava roka, pārējiem tikai kauliņu skaits, un
 * nekad sēkla, jo no sēklas var izrēķināt visas izdales (`createDealRng`).
 */

describe("classicPlayerSnapshot", () => {
  const state = playing({
    hands: ["4-1 2-2", "5-5 0-0 0-1", "1-6", "6-6 3-3"],
    line: "3-4",
    turn: 0,
    lead: 3,
    passesInRow: 1,
    passedOn: ["", "", "2 3", ""],
    round: 3,
    turnId: 17,
    target: 150,
    totals: [10, 20, 0, 5],
    gains: [
      { round: 1, kind: "out", seat: 1, gain: 20 },
      { round: 2, kind: "out", seat: 0, gain: 10 }
    ]
  });

  it("during a round shows the seat its own hand, only the number of tiles of the others, and who passed on which numbers", () => {
    expect(classicPlayerSnapshot(state, 1)).toEqual({
      rules: "classic",
      seat: 1,
      target: 150,
      round: 3,
      turnId: 17,
      totals: [10, 20, 0, 5],
      gains: [
        { round: 1, kind: "out", seat: 1, gain: 20 },
        { round: 2, kind: "out", seat: 0, gain: 10 }
      ],
      phase: {
        kind: "playing",
        hand: tiles("5-5 0-0 0-1"),
        handCounts: [2, 3, 1, 2],
        line: line("3-4"),
        turn: 0,
        passesInRow: 1,
        lead: 3,
        passedOn: [pipFlags(""), pipFlags(""), pipFlags("2 3"), pipFlags("")]
      }
    });
  });

  it("never contains the seed or another seat's tiles", () => {
    const started = startClassicMatch({ seed: "secret-seed-123", target: 100 });
    if (!started.ok) throw new Error("expected start");
    for (const seat of [0, 1, 2, 3] as const) {
      const text = JSON.stringify(classicPlayerSnapshot(started.state, seat));
      expect(text).not.toContain("secret-seed-123");
      expect(text).not.toContain("hands");
    }
    const view = classicPlayerSnapshot(state, 2);
    expect(view.phase).toMatchObject({ kind: "playing", hand: [tile("1-6")] });
  });

  it("after a round shows every hand, because the round's result is public", () => {
    const over = applyClassicCommand(
      playing({ hands: ["3-0", "6-6", "4-5", "6-5 1-1"], line: "2-3", turn: 0 }),
      { type: "PLAY", seat: 0, turnId: 10, tile: tile("3-0"), end: "right" }
    ).state;
    const view = classicPlayerSnapshot(over, 3);
    expect(view.phase).toEqual(over.phase);
    expect(view.totals).toEqual([34, 0, 0, 0]);
  });

  it("after the match shows the standings and the last round", () => {
    const over = applyClassicCommand(
      playing({ hands: ["3-0", "6-6", "4-5", "6-5 1-1"], line: "2-3", turn: 0, totals: [70, 0, 0, 0] }),
      { type: "PLAY", seat: 0, turnId: 10, tile: tile("3-0"), end: "right" }
    ).state;
    expect(over.phase.kind).toBe("matchOver");
    expect(classicPlayerSnapshot(over, 2).phase).toEqual(over.phase);
  });
});
