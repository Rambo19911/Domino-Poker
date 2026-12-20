import { describe, expect, it } from "vitest";

import { getFullSet } from "../../src/dominoTile";
import { shuffleMultiplayerDominoSet } from "../../src/multiplayer/determinism";
import {
  CLASSIC_CONFIG,
  applyClassicCommand,
  startClassicMatch,
  type ClassicStartResult,
  type ClassicState,
  type Seat
} from "../../src/classic";
import { key, lineText, tile } from "./fixtures";

/**
 * 1. slānis: zelta gadījumi (04. daļa §1). Katrs tests sākas ar noteikuma numuru no
 * 01. daļas (`R5 …`). Testi izsauc dzinēju tāpat kā serveris (`startClassicMatch`,
 * `applyClassicCommand`) un pārbauda to, ko redz spēlētājs: stāvokli, notikumus, kļūdas.
 */

describe("CLASSIC_CONFIG", () => {
  it("pins every number the rules and the rooms read from it", () => {
    expect(CLASSIC_CONFIG).toEqual({
      handSize: 7,
      openingTile: { side1: 6, side2: 6 },
      target: { min: 50, max: 300, step: 50, default: 100 },
      turnMs: 20_000,
      countdownMs: 10_000,
      rematchCountdownMs: 20_000,
      passPauseMs: 1_500,
      roundPauseMs: 8_000,
      idleMarkAfterTimeouts: 3
    });
  });

  it("cannot be changed at run time", () => {
    expect(Object.isFrozen(CLASSIC_CONFIG)).toBe(true);
    expect(Object.isFrozen(CLASSIC_CONFIG.target)).toBe(true);
    expect(Object.isFrozen(CLASSIC_CONFIG.openingTile)).toBe(true);
  });
});

function started(seed: string, target = 100): ClassicState {
  const result = startClassicMatch({ seed, target });
  if (!result.ok) {
    throw new Error(`Expected the match to start: ${JSON.stringify(result.errors)}`);
  }
  return result.state;
}

function playingPhase(state: ClassicState) {
  if (state.phase.kind !== "playing") {
    throw new Error(`Expected phase playing, got ${state.phase.kind}.`);
  }
  return state.phase;
}

/** Pirmā sēkla, kuras 1. raunda izdalē 6-6 ir dotajai vietai (izdale: 7 pēc kārtas katram). */
function seedWhere66IsAt(seat: Seat): string {
  for (let index = 0; index < 1000; index += 1) {
    const seed = `golden-66-${index}`;
    const deck = shuffleMultiplayerDominoSet(`${seed}:1`);
    const position = deck.findIndex((t) => t.side1 === 6 && t.side2 === 6);
    if (Math.floor(position / 7) === seat) {
      return seed;
    }
  }
  throw new Error(`No seed puts 6-6 at seat ${seat}.`);
}

describe("R1 R2 deal", () => {
  it("R1 the set is double-six: 28 tiles, every pair 0-0..6-6 exactly once", () => {
    const state = started("golden-r1");
    const phase = playingPhase(state);
    const onTable = phase.line.tiles.map((p) => key({ side1: p.left, side2: p.right }));
    const inHands = phase.hands.flat().map(key);

    expect([...onTable, ...inHands].sort()).toEqual(getFullSet().map(key).sort());
  });

  it("R1 R2 the deal is the Domino Poker shuffle of seed:round, 7 tiles to each seat in turn", () => {
    const seed = "golden-r2";
    const deck = shuffleMultiplayerDominoSet(`${seed}:1`);
    const phase = playingPhase(started(seed));
    const dealt = [0, 1, 2, 3].map((seat) => deck.slice(seat * 7, seat * 7 + 7).map(key));
    const withoutOpening = dealt.map((hand) => hand.filter((k) => k !== "6-6"));

    expect(phase.hands.map((hand) => hand.map(key))).toEqual(withoutOpening);
  });

  it("R2 every seat holds 7 tiles; the 6-6 holder has 6 left after the opening", () => {
    const phase = playingPhase(started("golden-r2b"));
    const counts = phase.hands.map((hand) => hand.length);

    expect(counts.filter((n) => n === 7)).toHaveLength(3);
    expect(counts[phase.lead]).toBe(6);
    expect(CLASSIC_CONFIG.handSize).toBe(7);
  });

  it("R1 R2 the same seed always deals the same hands", () => {
    expect(started("golden-same")).toEqual(started("golden-same"));
    expect(playingPhase(started("golden-same")).hands).not.toEqual(
      playingPhase(started("golden-other")).hands
    );
  });
});

describe("R3 opening", () => {
  // Interpretācija: R3 "Dators to izdara pats" lasīts burtiski, tāpat kā R7 "Izlaišanu izdara
  // dators pats": kodols pats noliek 6-6 spēles sākumā (notikums PLAYED ar source "opening").
  // 04. daļas piemērs "jebkurš cits kauliņš tiek atteikts" tad nozīmē: 6-6 īpašnieks pirmo
  // gājienu nevar aizstāt ar citu kauliņu, jo kārta jau ir pārgājusi nākamajam.
  it("R3 the 6-6 holder starts and must play the 6-6 (the core plays it at once)", () => {
    const seed = seedWhere66IsAt(2);
    const result = startClassicMatch({ seed, target: 100 });
    if (!result.ok) throw new Error("expected start");
    const phase = playingPhase(result.state);

    expect(result.events.slice(0, 2)).toEqual([
      { type: "ROUND_STARTED", round: 1, lead: 2 },
      { type: "PLAYED", seat: 2, tile: tile("6-6"), end: "left", source: "opening" }
    ]);
    expect(phase.lead).toBe(2);
    expect(lineText(phase.line)).toBe("6-6");
    expect(phase.turn).not.toBe(2);
    expect(phase.hands[2].map(key)).not.toContain("6-6");
  });

  it("R3 the 6-6 holder cannot open with any other tile", () => {
    const seed = seedWhere66IsAt(2);
    const state = started(seed);
    const other = playingPhase(state).hands[2][0]!;
    const result = applyClassicCommand(state, {
      type: "PLAY",
      seat: 2,
      turnId: state.turnId,
      tile: other,
      end: "left"
    });

    expect(result.errors.map((e) => e.code)).toEqual(["not_your_turn"]);
    expect(result.state).toBe(state);
    expect(result.events).toEqual([]);
  });

  it("R3 the opening is 6-6 whichever seat holds it", () => {
    for (const seat of [0, 1, 2, 3] as const) {
      const phase = playingPhase(started(seedWhere66IsAt(seat)));
      expect(phase.lead).toBe(seat);
      expect(lineText(phase.line)).toBe("6-6");
    }
  });
});

describe("R11 target at the start", () => {
  function codes(result: ClassicStartResult): readonly string[] {
    return result.ok ? [] : result.errors.map((e) => e.code);
  }

  it("R11 the target is 50..300 in steps of 50; the default 100 is one of them", () => {
    for (const target of [50, 100, 150, 200, 250, 300, CLASSIC_CONFIG.target.default]) {
      const result = startClassicMatch({ seed: "golden-target", target });
      expect(result.ok && result.state.target).toBe(target);
    }
  });

  it("R11 any other target is refused with invalid_setup, never thrown", () => {
    for (const target of [0, 49, 51, 75, 299, 301, 350, 100.5, Number.NaN, "100", null]) {
      expect(codes(startClassicMatch({ seed: "golden-target", target }))).toEqual(["invalid_setup"]);
    }
  });

  it("R11 a missing or empty seed and a malformed setup are refused", () => {
    expect(codes(startClassicMatch({ seed: "", target: 100 }))).toEqual(["invalid_setup"]);
    expect(codes(startClassicMatch({ seed: 7, target: 100 }))).toEqual(["invalid_setup"]);
    expect(codes(startClassicMatch({ target: 100 }))).toEqual(["invalid_setup"]);
    expect(codes(startClassicMatch(null))).toEqual(["invalid_setup"]);
    expect(codes(startClassicMatch("seed"))).toEqual(["invalid_setup"]);
  });

  it("R11 a new match starts at round 1 with every total 0", () => {
    const state = started("golden-new", 150);
    expect(state.round).toBe(1);
    expect(state.totals).toEqual([0, 0, 0, 0]);
    expect(state.gains).toEqual([]);
    expect(state.target).toBe(150);
  });
});
