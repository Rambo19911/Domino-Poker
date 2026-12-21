import { describe, expect, it } from "vitest";

import { createSeededRng } from "../../src/multiplayer/determinism";
import { chooseMove, playBotMatch, type ClassicBotView, type Play } from "../../src/classic";

/**
 * Botu spēle līdz beigām (`playBotMatch`): to lieto mērījums `classic:bots` un stipruma testi.
 * Bota gājienu sūta caur kodolu tāpat kā serveris, tāpēc neatļauts gājiens tiek atteikts un
 * saskaitīts, nevis klusi pieņemts.
 */

describe("playBotMatch", () => {
  it("plays a match of four bots to the end and ranks all four seats, with no illegal move", () => {
    const match = playBotMatch({ seed: "selfplay-1", target: 100 }, ["easy", "normal", "hard", "easy"], createSeededRng("selfplay-1"));
    expect([...match.standings].sort()).toEqual([0, 1, 2, 3]);
    expect(match.illegal).toBe(0);
  });

  it("is repeatable: the same seeds give the same result", () => {
    const run = () => playBotMatch({ seed: "selfplay-2", target: 150 }, ["easy", "easy", "easy", "easy"], createSeededRng("r"));
    expect(run()).toEqual(run());
  });

  it("counts a bot's illegal play, lets the clock play for it, and still finishes the match", () => {
    // Bots, kas liek kauliņu no virknes (tāda rokā nekad nav), ja vien virkne nav tukša.
    const cheat = (view: ClassicBotView): Play => {
      const placed = view.line.tiles[0];
      return placed === undefined ? view.plays[0] : { tile: { side1: placed.left, side2: placed.right }, end: "left" };
    };
    const match = playBotMatch({ seed: "selfplay-3", target: 50 }, ["normal", "normal", "normal", "normal"], createSeededRng("c"), cheat);
    expect(match.illegal).toBeGreaterThan(0);
    expect([...match.standings].sort()).toEqual([0, 1, 2, 3]);
  });

  it("uses chooseMove when no chooser is given", () => {
    const seeds = { seed: "selfplay-4", target: 50 } as const;
    const levels = ["normal", "easy", "easy", "easy"] as const;
    expect(playBotMatch(seeds, levels, createSeededRng("d"))).toEqual(playBotMatch(seeds, levels, createSeededRng("d"), chooseMove));
  });

  it("plays nothing for an invalid setup", () => {
    expect(playBotMatch({ seed: "", target: 100 }, ["easy", "easy", "easy", "easy"], createSeededRng("e"))).toEqual({ standings: [], illegal: 0 });
  });
});
