import { describe, expect, it } from "vitest";

import { getFullSet } from "../../src/dominoTile";
import { shuffleMultiplayerDominoSet } from "../../src/multiplayer/determinism";
import {
  CLASSIC_CONFIG,
  applyClassicCommand,
  legalPlays,
  startClassicMatch,
  type ClassicResult,
  type ClassicStartResult,
  type ClassicState,
  type Seat
} from "../../src/classic";
import { ends, key, line, lineText, passedText, playing, tile, tiles } from "./fixtures";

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
      idleMarkAfterTimeouts: 3,
      potSharePercent: { first: 70, second: 30 }
    });
  });

  it("cannot be changed at run time", () => {
    expect(Object.isFrozen(CLASSIC_CONFIG)).toBe(true);
    expect(Object.isFrozen(CLASSIC_CONFIG.target)).toBe(true);
    expect(Object.isFrozen(CLASSIC_CONFIG.openingTile)).toBe(true);
    expect(Object.isFrozen(CLASSIC_CONFIG.potSharePercent)).toBe(true);
  });

  it("shares out the whole pot", () => {
    expect(CLASSIC_CONFIG.potSharePercent.first + CLASSIC_CONFIG.potSharePercent.second).toBe(100);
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

  it("R11 any non-empty seed starts a match, even one character long", () => {
    expect(startClassicMatch({ seed: "x", target: 100 }).ok).toBe(true);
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

/** Spēlētāja gājiens tieši tā, kā to sūtītu serveris: vieta, gājiena id, kauliņš, gals. */
function play(state: ClassicState, seat: Seat, text: string, end: "left" | "right"): ClassicResult {
  return applyClassicCommand(state, { type: "PLAY", seat, turnId: state.turnId, tile: tile(text), end });
}

function accepted(result: ClassicResult): ClassicState {
  if (result.errors.length > 0) {
    throw new Error(`Expected the command to be accepted: ${JSON.stringify(result.errors)}`);
  }
  return result.state;
}

function errorCodes(result: ClassicResult): readonly string[] {
  return result.errors.map((e) => e.code);
}

describe("R5 turn order", () => {
  // Rokas: katram ir tieši tas, ko likt pa labi, un 0-x kauliņš, kas neder (vai nav izvēlēts).
  const start = playing({
    hands: ["6-3 0-1", "4-5 0-2", "5-6 0-3", "6-6 0-4"],
    line: "2-4",
    turn: 1,
    turnId: 10
  });

  it("R5 turns go clockwise 1 → 2 → 3 → 0 and every turn gets the next turnId", () => {
    const afterSeat1 = accepted(play(start, 1, "4-5", "right"));
    expect(playingPhase(afterSeat1).turn).toBe(2);
    expect(afterSeat1.turnId).toBe(11);

    const afterSeat2 = accepted(play(afterSeat1, 2, "5-6", "right"));
    expect(playingPhase(afterSeat2).turn).toBe(3);
    expect(afterSeat2.turnId).toBe(12);

    const afterSeat3 = accepted(play(afterSeat2, 3, "6-6", "right"));
    expect(playingPhase(afterSeat3).turn).toBe(0);
    expect(afterSeat3.turnId).toBe(13);
    expect(lineText(playingPhase(afterSeat3).line)).toBe("2-4 4-5 5-6 6-6");
  });

  it("R5 the opening 6-6 is turn 1 and every later turn, passes included, adds one", () => {
    const result = startClassicMatch({ seed: seedWhere66IsAt(1), target: 100 });
    if (!result.ok) throw new Error("expected start");
    const passes = result.events.filter((e) => e.type === "PASSED").length;
    expect(result.state.turnId).toBe(2 + passes);
  });

  it("R5 a player's move is one PLAYED event with the seat, the tile and the end", () => {
    const result = play(start, 1, "4-5", "right");
    expect(result.events).toEqual([
      { type: "PLAYED", seat: 1, tile: tile("4-5"), end: "right", source: "player" }
    ]);
    expect(playingPhase(result.state).hands[1]).toEqual(tiles("0-2"));
  });

  it("R5 only the seat whose turn it is may play", () => {
    const result = play(start, 2, "5-6", "right");
    expect(errorCodes(result)).toEqual(["not_your_turn"]);
    expect(result.state).toBe(start);
    expect(result.events).toEqual([]);
  });

  it("R5 a late or repeated command (old turnId) is refused with stale_turn", () => {
    const stale = applyClassicCommand(start, { type: "PLAY", seat: 1, turnId: 9, tile: tile("4-5"), end: "right" });
    expect(errorCodes(stale)).toEqual(["stale_turn"]);
    expect(stale.state).toBe(start);

    const afterSeat1 = accepted(play(start, 1, "4-5", "right"));
    const repeated = applyClassicCommand(afterSeat1, { type: "PLAY", seat: 2, turnId: 10, tile: tile("5-6"), end: "right" });
    expect(errorCodes(repeated)).toEqual(["stale_turn"]);
  });
});

describe("R6 placing a tile", () => {
  const state = playing({ hands: ["4-1 2-2 4-4 1-3", "5-5", "5-6", "6-6"], line: "3-4", turn: 0 });

  it("R6 a tile goes on an end that shows one of its numbers; its other number becomes the new end", () => {
    const right = accepted(play(state, 0, "4-1", "right"));
    expect(lineText(playingPhase(right).line)).toBe("3-4 4-1");
    expect(ends(playingPhase(right).line)).toBe("3/1");

    const left = accepted(play(state, 0, "1-3", "left"));
    expect(lineText(playingPhase(left).line)).toBe("1-3 3-4");
    expect(ends(playingPhase(left).line)).toBe("1/4");
  });

  it("R6 the tile may be named either way round; the line and the event use the tile as held", () => {
    const result = play(state, 0, "1-4", "right");
    expect(lineText(playingPhase(accepted(result)).line)).toBe("3-4 4-1");
    expect(result.events[0]).toEqual({ type: "PLAYED", seat: 0, tile: tile("4-1"), end: "right", source: "player" });
  });

  it("R6 a tile that does not match the chosen end is refused with illegal_play", () => {
    expect(errorCodes(play(state, 0, "2-2", "left"))).toEqual(["illegal_play"]);
    expect(errorCodes(play(state, 0, "2-2", "right"))).toEqual(["illegal_play"]);
    expect(errorCodes(play(state, 0, "4-1", "left"))).toEqual(["illegal_play"]);
    expect(play(state, 0, "4-1", "left").state).toBe(state);
  });

  it("R6 a tile that is not in the player's hand is refused with tile_not_in_hand", () => {
    const result = play(state, 0, "5-5", "left");
    expect(errorCodes(result)).toEqual(["tile_not_in_hand"]);
    expect(result.state).toBe(state);
  });

  it("R6 a double stands crosswise and opens no new end", () => {
    const afterDouble = accepted(play(state, 0, "4-4", "right"));
    expect(lineText(playingPhase(afterDouble).line)).toBe("3-4 4-4");
    expect(ends(playingPhase(afterDouble).line)).toBe("3/4");
  });

  // 6e: virkne pati zina, kur tajā ir raunda pirmais kauliņš, lai visi to zīmē vienādi
  // (arī tas, kurš pievienojas raunda vidū). Kauliņš kreisajā galā pirmo pabīda par vienu.
  it("R6 the line knows where the round's first tile lies: a tile on the left moves it one along, a tile on the right does not", () => {
    const table = playing({ hands: ["4-1 2-1 1-3", "5-5", "5-6", "6-6"], line: "3-4", turn: 0 });
    expect(playingPhase(table).line.first).toBe(0);

    expect(playingPhase(accepted(play(table, 0, "4-1", "right"))).line).toEqual(line("3-4 4-1@0", 0));

    // Nobody else can play on 1/4, so the turn comes back to seat 0.
    const oneLeft = accepted(play(table, 0, "1-3", "left"));
    expect(playingPhase(oneLeft).line).toEqual(line("1-3@0 3-4", 1));
    expect(playingPhase(accepted(play(oneLeft, 0, "2-1", "left"))).line).toEqual(line("2-1@0 1-3@0 3-4", 2));
    expect(playingPhase(accepted(play(oneLeft, 0, "4-1", "right"))).line).toEqual(line("1-3@0 3-4 4-1@0", 1));
  });

  it("R6 the round's first tile is where it was when the round is over", () => {
    const lastTile = playing({ hands: ["1-3", "5-5 5-0", "5-6", "6-6"], line: "3-4", turn: 0 });
    const over = accepted(play(lastTile, 0, "1-3", "left"));
    expect(over.phase).toMatchObject({ kind: "roundOver", result: { kind: "out", line: line("1-3@0 3-4", 1) } });
  });

  // Interpretācija (02. daļa): ja abi gali rāda vienu skaitli, kauliņš der abos galos un tie ir
  // divi atšķirīgi gājieni, jo virkne izskatās citādi. Abi ir atļauti.
  it("R6 a tile that fits both ends is two different plays, even when both ends show the same number", () => {
    const sameNumber = playing({ hands: ["3-5 0-0", "5-1", "2-2", "4-4"], line: "3-3", turn: 0 });
    expect(legalPlays(tiles("3-5"), line("3-3"))).toEqual([
      { tile: tile("3-5"), end: "left" },
      { tile: tile("3-5"), end: "right" }
    ]);
    expect(lineText(playingPhase(accepted(play(sameNumber, 0, "3-5", "left"))).line)).toBe("5-3 3-3");
    expect(lineText(playingPhase(accepted(play(sameNumber, 0, "3-5", "right"))).line)).toBe("3-3 3-5");

    expect(legalPlays(tiles("3-5 0-0"), line("3-4 4-5"))).toEqual([
      { tile: tile("3-5"), end: "left" },
      { tile: tile("3-5"), end: "right" }
    ]);
  });

  // Interpretācija (02. daļa): uz tukšas virknes gals netiek ņemts vērā; pirmais kauliņš ir
  // `left` un stāv tā, kā spēlētājs to tur. Katrs izdalītais kauliņš ir "mazākais-lielākais"
  // (`getFullSet`), tāpēc īstā spēlē mazākais skaitlis ir pa kreisi (pārbaudīts R4 testā).
  it("R6 on an empty line any end is accepted as left, and the tile lies as held, whichever way it is named", () => {
    const empty = playing({ hands: ["1-1", "2-5 6-6", "2-3", "4-4"], line: "", turn: 1 });
    const result = play(empty, 1, "5-2", "right");
    expect(playingPhase(accepted(result)).line).toEqual(line("2-5@1", 0));
    expect(result.events[0]).toEqual({ type: "PLAYED", seat: 1, tile: tile("2-5"), end: "left", source: "player" });
    expect(legalPlays(tiles("2-5 6-6"), line(""))).toEqual([
      { tile: tile("2-5"), end: "left" },
      { tile: tile("6-6"), end: "left" }
    ]);
  });
});

describe("R7 passing", () => {
  it("R7 the core passes only when no tile fits: a fitting tile keeps the turn with the player", () => {
    // Gals 3, nākamajam rokā 3-1 → kārta paliek viņam, PASSED nav.
    const state = playing({ hands: ["5-3 6-6", "3-1 0-0", "2-2", "4-4"], line: "5-5", turn: 0 });
    const result = play(state, 0, "5-3", "right");
    expect(result.events.map((e) => e.type)).toEqual(["PLAYED"]);
    expect(playingPhase(result.state).turn).toBe(1);
    expect(playingPhase(result.state).passesInRow).toBe(0);
  });

  it("R7 with no fitting tile the core passes at once for that player and the turn moves on", () => {
    // Pēc 5-3 gali ir 5/3. Vietai 1 rokā 0-0 un 2-2: neder → PASSED; vietai 2 ir 3-4.
    const state = playing({ hands: ["5-3 6-6", "0-0 2-2", "3-4", "1-1"], line: "5-5", turn: 0, turnId: 10 });
    const result = play(state, 0, "5-3", "right");
    expect(result.events).toEqual([
      { type: "PLAYED", seat: 0, tile: tile("5-3"), end: "right", source: "player" },
      { type: "PASSED", seat: 1 }
    ]);
    const phase = playingPhase(result.state);
    expect(phase.turn).toBe(2);
    expect(phase.passesInRow).toBe(1);
    expect(phase.hands[1]).toEqual(tiles("0-0 2-2"));
    expect(result.state.turnId).toBe(12);
  });

  it("R7 several players in a row may pass; a play resets the count", () => {
    const state = playing({ hands: ["5-3 6-6", "0-0", "2-2", "1-1 3-6"], line: "5-5", turn: 0 });
    const afterPlay = play(state, 0, "5-3", "right");
    expect(afterPlay.events.map((e) => e.type)).toEqual(["PLAYED", "PASSED", "PASSED"]);
    expect(playingPhase(afterPlay.state).turn).toBe(3);
    expect(playingPhase(afterPlay.state).passesInRow).toBe(2);

    const afterReset = accepted(play(afterPlay.state, 3, "3-6", "right"));
    expect(playingPhase(afterReset).turn).toBe(0);
    expect(playingPhase(afterReset).passesInRow).toBe(0);
  });

  it("R7 a pass is remembered with the numbers on the open ends: everyone now knows that seat holds none of them", () => {
    // Pēc 5-3 gali ir 5/3. Vieta 1 izlaiž → tai nav ne 5, ne 3.
    const state = playing({ hands: ["5-3 6-6", "0-0 2-2", "3-4", "1-1"], line: "5-5", turn: 0 });
    expect(passedText(playingPhase(state).passedOn)).toEqual(["", "", "", ""]);
    const phase = playingPhase(play(state, 0, "5-3", "right").state);
    expect(passedText(phase.passedOn)).toEqual(["", "3 5", "", ""]);
  });

  it("R7 a pass on the lowest and highest numbers (0 and 6) is remembered as such", () => {
    // Pēc 5-6 gali ir 0/6. Vietai 1 rokā 1-1 3-4 → izlaiž.
    const state = playing({ hands: ["5-6 3-3", "1-1 3-4", "4-6", "1-2"], line: "0-2 2-5", turn: 0 });
    expect(passedText(playingPhase(play(state, 0, "5-6", "right").state).passedOn)).toEqual(["", "0 6", "", ""]);
  });

  it("R7 passes add up during a round; when both ends show one number, that one number is remembered", () => {
    // Vieta 1 jau izlaida uz 4. Pēc 2-3 kreisajā galā abi gali ir 3, tāpēc klāt nāk tikai 3.
    const state = playing({
      hands: ["2-3 6-6", "0-0 1-1", "3-4", "6-5"],
      line: "2-5 5-3",
      turn: 0,
      passedOn: ["", "4", "", ""]
    });
    const phase = playingPhase(play(state, 0, "2-3", "left").state);
    expect(lineText(phase.line)).toBe("3-2 2-5 5-3");
    expect(passedText(phase.passedOn)).toEqual(["", "3 4", "", ""]);
  });

  it("R7 a new round, and the first round of a match, start with no passes remembered", () => {
    const first = playingPhase(started("passes-first"));
    expect(passedText(first.passedOn)).toEqual(["", "", "", ""]);
    const won = accepted(
      play(playing({ hands: ["3-0", "6-6", "4-5", "6-5 1-1"], line: "2-3", turn: 0, passedOn: ["", "3", "3", ""] }), 0, "3-0", "right")
    );
    expect(passedText(playingPhase(nextRound(won).state).passedOn)).toEqual(["", "", "", ""]);
  });

  it("R7 there is no PASS command: passing by hand is refused", () => {
    const state = playing({ hands: ["5-3", "0-0", "2-2", "1-1"], line: "5-5", turn: 0 });
    const result = applyClassicCommand(state, { type: "PASS", seat: 0, turnId: state.turnId });
    expect(errorCodes(result)).toEqual(["invalid_command"]);
    expect(result.state).toBe(state);
  });
});

describe("R8a R10 going out", () => {
  // Vieta 0 liek pēdējo kauliņu 3-0. Pārējiem paliek 12 (6-6), 9 (4-5) un 13 (6-5 1-1).
  const lastTile = playing({
    hands: ["3-0", "6-6", "4-5", "6-5 1-1"],
    line: "2-3",
    turn: 0,
    round: 2,
    totals: [10, 0, 5, 0],
    gains: [{ round: 1, kind: "out", seat: 0, gain: 10 }]
  });

  it("R8a the round ends when a player lays their last tile (went out)", () => {
    const result = play(lastTile, 0, "3-0", "right");
    expect(result.state.phase).toEqual({
      kind: "roundOver",
      nextLead: 0,
      result: {
        kind: "out",
        winner: 0,
        gain: 34,
        hands: [[], tiles("6-6"), tiles("4-5"), tiles("6-5 1-1")],
        line: line("2-3 3-0@0")
      }
    });
    expect(result.events.map((e) => e.type)).toEqual(["PLAYED", "ROUND_ENDED"]);
  });

  it("R10 the winner gets the other three hands: 12 + 9 + 13 = 34", () => {
    const result = play(lastTile, 0, "3-0", "right");
    expect(result.state.totals).toEqual([44, 0, 5, 0]);
    expect(result.state.gains).toEqual([
      { round: 1, kind: "out", seat: 0, gain: 10 },
      { round: 2, kind: "out", seat: 0, gain: 34 }
    ]);
    expect(result.events[1]).toEqual({
      type: "ROUND_ENDED",
      round: 2,
      totals: [44, 0, 5, 0],
      result: {
        kind: "out",
        winner: 0,
        gain: 34,
        hands: [[], tiles("6-6"), tiles("4-5"), tiles("6-5 1-1")],
        line: line("2-3 3-0@0")
      }
    });
  });

  it("R8a after the round is over nobody can play until NEXT_ROUND", () => {
    const over = accepted(play(lastTile, 0, "3-0", "right"));
    const result = applyClassicCommand(over, { type: "PLAY", seat: 1, turnId: over.turnId, tile: tile("6-6"), end: "left" });
    expect(errorCodes(result)).toEqual(["wrong_phase"]);
    expect(result.state).toBe(over);
  });
});

/** NEXT_ROUND tā, kā to sūta serveris pēc `roundPauseMs` vai SP pārlūks. */
function nextRound(state: ClassicState): ClassicResult {
  return applyClassicCommand(state, { type: "NEXT_ROUND" });
}

describe("R8b R9 blocked round", () => {
  // Vieta 0 liek 3-0 → gali 3/0. Nevienam citam nav ne 3, ne 0, un pašai vietai 0 arī ne.
  it("R8b three passes in a row do not end the round", () => {
    const state = playing({ hands: ["3-0 0-1", "2-4", "4-5", "6-6"], line: "3-3", turn: 0 });
    const result = play(state, 0, "3-0", "right");
    expect(result.events.map((e) => e.type)).toEqual(["PLAYED", "PASSED", "PASSED", "PASSED"]);
    expect(playingPhase(result.state).turn).toBe(0);
    expect(playingPhase(result.state).passesInRow).toBe(3);
  });

  it("R9 tie for lowest hand: nobody scores (hands 6, 6, 9, 14)", () => {
    const state = playing({
      hands: ["3-0 1-5", "2-4", "4-5", "6-6 1-1"],
      line: "3-3",
      turn: 0,
      lead: 2,
      round: 4,
      totals: [20, 30, 0, 12]
    });
    const result = play(state, 0, "3-0", "right");

    expect(result.events.map((e) => e.type)).toEqual([
      "PLAYED",
      "PASSED",
      "PASSED",
      "PASSED",
      "PASSED",
      "ROUND_ENDED"
    ]);
    expect(result.events.filter((e) => e.type === "PASSED")).toEqual([
      { type: "PASSED", seat: 1 },
      { type: "PASSED", seat: 2 },
      { type: "PASSED", seat: 3 },
      { type: "PASSED", seat: 0 }
    ]);
    expect(result.state.phase).toEqual({
      kind: "roundOver",
      nextLead: 3,
      result: {
        kind: "blockedTie",
        hands: [tiles("1-5"), tiles("2-4"), tiles("4-5"), tiles("6-6 1-1")],
        line: line("3-3 3-0@0")
      }
    });
    expect(result.state.totals).toEqual([20, 30, 0, 12]);
    expect(result.state.gains).toEqual([{ round: 4, kind: "blockedTie", seat: null, gain: 0 }]);
  });

  it("R9 R10 blocked: the lowest hand wins and gets the other three hands, its own pips are not taken off", () => {
    // Beigās: vieta 0 = 9 (4-5), vieta 1 = 6 (2-4), vieta 2 = 2 (1-1), vieta 3 = 18 (6-6 1-5).
    const state = playing({
      hands: ["3-0 4-5", "2-4", "1-1", "6-6 1-5"],
      line: "3-3",
      turn: 0,
      lead: 0,
      totals: [0, 0, 40, 0]
    });
    const result = play(state, 0, "3-0", "right");

    expect(result.state.phase).toEqual({
      kind: "roundOver",
      nextLead: 2,
      result: {
        kind: "blocked",
        winner: 2,
        gain: 33,
        hands: [tiles("4-5"), tiles("2-4"), tiles("1-1"), tiles("6-6 1-5")],
        line: line("3-3 3-0@0")
      }
    });
    expect(result.state.totals).toEqual([0, 0, 73, 0]);
    expect(result.state.gains).toEqual([{ round: 2, kind: "blocked", seat: 2, gain: 33 }]);
  });
});

describe("R4 next round", () => {
  const tie = accepted(
    play(
      playing({ hands: ["3-0 1-5", "2-4", "4-5", "6-6 1-1"], line: "3-3", turn: 0, lead: 2, round: 4 }),
      0,
      "3-0",
      "right"
    )
  );

  it("R4 the winner of the last round starts the next one and may start with any tile", () => {
    const won = accepted(
      play(playing({ hands: ["3-0", "6-6", "4-5", "6-5 1-1"], line: "2-3", turn: 0, lead: 3, round: 2 }), 0, "3-0", "right")
    );
    const result = nextRound(won);
    const phase = playingPhase(result.state);

    expect(result.events).toEqual([{ type: "ROUND_STARTED", round: 3, lead: 0 }]);
    expect(result.state.round).toBe(3);
    expect(result.state.turnId).toBe(won.turnId + 1);
    expect(phase).toMatchObject({ lead: 0, turn: 0, passesInRow: 0, line: { tiles: [], first: 0 } });
    expect(legalPlays(phase.hands[0], phase.line)).toHaveLength(7);

    const anyTile = phase.hands[0].find((t) => t.side1 !== t.side2)!;
    const opened = accepted(play(result.state, 0, `${anyTile.side2}-${anyTile.side1}`, "right"));
    const low = Math.min(anyTile.side1, anyTile.side2);
    const high = Math.max(anyTile.side1, anyTile.side2);
    expect(lineText(playingPhase(opened).line)).toBe(`${low}-${high}`);
  });

  it("R4 every later round is a fresh deal of seed:round, 7 tiles each, and nobody plays for the lead", () => {
    const result = nextRound(tie);
    const deck = shuffleMultiplayerDominoSet("golden:5");
    const dealt = [0, 1, 2, 3].map((seat) => deck.slice(seat * 7, seat * 7 + 7).map(key));

    expect(playingPhase(result.state).hands.map((hand) => hand.map(key))).toEqual(dealt);
    expect(result.events.map((e) => e.type)).toEqual(["ROUND_STARTED"]);
  });

  // Interpretācija: "nākamais spēlētājs pēc iepriekšējā sācēja" = iepriekšējā raunda sācējs + 1
  // pulksteņrādītāja virzienā, arī ja arī iepriekšējais raunds beidzās neizšķirti.
  it("R4 after a tie the player after the previous lead starts (lead 2 → 3, lead 3 → 0)", () => {
    expect(playingPhase(accepted(nextRound(tie))).lead).toBe(3);

    const tieAfterLead3 = accepted(
      play(
        playing({ hands: ["3-0 1-5", "2-4", "4-5", "6-6 1-1"], line: "3-3", turn: 0, lead: 3 }),
        0,
        "3-0",
        "right"
      )
    );
    expect(tieAfterLead3.phase).toMatchObject({ kind: "roundOver", nextLead: 0 });
    expect(playingPhase(accepted(nextRound(tieAfterLead3))).lead).toBe(0);
  });

  it("R4 NEXT_ROUND during a round is refused with wrong_phase", () => {
    const state = playing({ hands: ["3-0 1-5", "2-4", "4-5", "6-6 1-1"], line: "3-3", turn: 0 });
    const result = nextRound(state);
    expect(errorCodes(result)).toEqual(["wrong_phase"]);
    expect(result.state).toBe(state);
  });
});

describe("R11 match end", () => {
  // Vieta 0 liek pēdējo kauliņu 6-4. Pārējiem paliek 0-1, 0-2|0-3 un 0-0: ieguvums 3 vai 4.
  function lastTileWorth(gain: 3 | 4, target: number, before: number): ClassicState {
    return playing({
      hands: ["6-4", "0-1", gain === 3 ? "0-2" : "0-3", "0-0"],
      line: "5-6",
      turn: 0,
      target,
      totals: [before, 0, 0, 0],
      gains: [{ round: 1, kind: "out", seat: 0, gain: before }]
    });
  }

  for (const target of [50, 100, 300]) {
    it(`R11 the match ends at the target, not before (target ${target})`, () => {
      const short = play(lastTileWorth(3, target, target - 4), 0, "6-4", "right");
      expect(short.state.totals[0]).toBe(target - 1);
      expect(short.state.phase.kind).toBe("roundOver");
      expect(short.events.map((e) => e.type)).toEqual(["PLAYED", "ROUND_ENDED"]);

      const reached = play(lastTileWorth(4, target, target - 4), 0, "6-4", "right");
      expect(reached.state.totals[0]).toBe(target);
      expect(reached.state.phase.kind).toBe("matchOver");
      expect(reached.events.map((e) => e.type)).toEqual(["PLAYED", "ROUND_ENDED", "MATCH_ENDED"]);
    });
  }

  it("R11 going past the target also ends the match", () => {
    const past = play(lastTileWorth(4, 100, 99), 0, "6-4", "right");
    expect(past.state.totals[0]).toBe(103);
    expect(past.state.phase.kind).toBe("matchOver");
  });

  it("R11 after the match nobody plays and NEXT_ROUND is refused", () => {
    const over = accepted(play(lastTileWorth(4, 100, 96), 0, "6-4", "right"));
    expect(errorCodes(nextRound(over))).toEqual(["wrong_phase"]);
    expect(nextRound(over).state).toBe(over);
    const late = applyClassicCommand(over, { type: "PLAY", seat: 1, turnId: over.turnId, tile: tile("0-1"), end: "left" });
    expect(errorCodes(late)).toEqual(["wrong_phase"]);
  });

  it("R11 the final screen keeps the last round's hands and line", () => {
    const over = accepted(play(lastTileWorth(4, 100, 96), 0, "6-4", "right"));
    expect(over.phase).toEqual({
      kind: "matchOver",
      standings: [0, 1, 2, 3],
      result: {
        kind: "out",
        winner: 0,
        gain: 4,
        hands: [[], tiles("0-1"), tiles("0-3"), tiles("0-0")],
        line: line("5-6 6-4@0")
      }
    });
  });
});

describe("R12 standings", () => {
  function finalRound(fixture: { totals: readonly [number, number, number, number]; gains: ClassicState["gains"]; lead: Seat; round: number }) {
    // Vieta 0 iziet ar 6-4 un saņem 4 (0-1, 0-3, 0-0): no 96 līdz 100.
    return play(
      playing({
        hands: ["6-4", "0-1", "0-3", "0-0"],
        line: "5-6",
        turn: 0,
        lead: fixture.lead,
        round: fixture.round,
        totals: fixture.totals,
        gains: fixture.gains
      }),
      0,
      "6-4",
      "right"
    );
  }

  it("R12 first place reached the target; the rest are ordered by total", () => {
    const result = finalRound({
      totals: [96, 40, 10, 20],
      gains: [
        { round: 1, kind: "out", seat: 1, gain: 40 },
        { round: 2, kind: "out", seat: 2, gain: 10 },
        { round: 3, kind: "out", seat: 3, gain: 20 },
        { round: 4, kind: "out", seat: 0, gain: 96 }
      ],
      lead: 0,
      round: 5
    });
    expect(result.events[2]).toEqual({ type: "MATCH_ENDED", standings: [0, 1, 3, 2], totals: [100, 40, 10, 20] });
    expect(result.state.phase).toMatchObject({ kind: "matchOver", standings: [0, 1, 3, 2] });
  });

  // Interpretācija: "kurš to sasniedza agrāk" = kura pēdējais uzvarētais raunds (tas, kurā
  // kopsumma kļuva par šo skaitli) bija agrāk. Vieta 1 uzvarēja jau 1. raundā, bet savus 40
  // sasniedza tikai 3. raundā; vieta 2 sasniedza 40 2. raundā, tāpēc ir augstāk.
  it("R12 equal totals: the one who reached that total earlier (earlier won round) is higher", () => {
    const result = finalRound({
      totals: [96, 40, 40, 0],
      gains: [
        { round: 1, kind: "out", seat: 1, gain: 10 },
        { round: 2, kind: "out", seat: 2, gain: 40 },
        { round: 3, kind: "out", seat: 1, gain: 30 },
        { round: 4, kind: "blockedTie", seat: null, gain: 0 },
        { round: 5, kind: "out", seat: 0, gain: 96 }
      ],
      lead: 1,
      round: 6
    });
    expect(result.state.phase).toMatchObject({ kind: "matchOver", standings: [0, 2, 1, 3] });
  });

  // Interpretācija: "kurš sēž agrāk pēc pēdējā raunda sācēja" = gājienu secība pēdējā raundā,
  // sākot ar pašu sācēju (sācējs, sācējs+1, …). Šeit sācējs ir vieta 2, kurai arī ir 0.
  it("R12 both 0: the one sitting earlier in the last round's order, starting from its lead, is higher", () => {
    const result = finalRound({
      totals: [96, 0, 0, 0],
      gains: [{ round: 1, kind: "out", seat: 0, gain: 96 }],
      lead: 2,
      round: 2
    });
    expect(result.state.phase).toMatchObject({ kind: "matchOver", standings: [0, 2, 3, 1] });
  });

  it("R12 zero totals follow the last lead even when the lead is the winner", () => {
    const result = finalRound({
      totals: [96, 0, 0, 0],
      gains: [{ round: 1, kind: "out", seat: 0, gain: 96 }],
      lead: 0,
      round: 2
    });
    expect(result.state.phase).toMatchObject({ kind: "matchOver", standings: [0, 1, 2, 3] });

    const fromSeat3 = finalRound({ totals: [96, 0, 0, 0], gains: [{ round: 1, kind: "out", seat: 0, gain: 96 }], lead: 3, round: 2 });
    expect(fromSeat3.state.phase).toMatchObject({ kind: "matchOver", standings: [0, 3, 1, 2] });
  });
});

describe("R13 turn clock", () => {
  const state = playing({ hands: ["2-2 4-1 1-3", "5-5", "1-6", "6-6"], line: "3-4", turn: 0, turnId: 10 });

  it("R13 the turn clock is 20 s", () => {
    expect(CLASSIC_CONFIG.turnMs).toBe(20_000);
  });

  it("R13 when the clock runs out the core plays for that seat with the normal bot", () => {
    // Gali 5/0. Pirmais atļautais būtu 0-1; `normal` liek smago 5-6 (03. daļa, 1. noteikums).
    const clock = playing({ hands: ["0-1 3-4 5-6", "6-6", "1-1", "2-2"], line: "5-2 2-0", turn: 0, turnId: 10 });
    const result = applyClassicCommand(clock, { type: "TIMEOUT", seat: 0, turnId: 10 });
    expect(result.errors).toEqual([]);
    expect(result.events[0]).toEqual({ type: "PLAYED", seat: 0, tile: tile("5-6"), end: "left", source: "timeout" });
    expect(lineText(playingPhase(result.state).line)).toBe("6-5 5-2 2-0");
    expect(playingPhase(result.state).hands[0]).toEqual(tiles("0-1 3-4"));
    expect(result.state.turnId).toBeGreaterThan(10);
  });

  it("R13 a timeout for an old turn, another seat, or between rounds is refused", () => {
    expect(errorCodes(applyClassicCommand(state, { type: "TIMEOUT", seat: 0, turnId: 9 }))).toEqual(["stale_turn"]);
    expect(errorCodes(applyClassicCommand(state, { type: "TIMEOUT", seat: 1, turnId: 10 }))).toEqual(["not_your_turn"]);
    const over = accepted(play(playing({ hands: ["3-0", "6-6", "4-5", "1-1"], line: "2-3", turn: 0 }), 0, "3-0", "right"));
    expect(errorCodes(applyClassicCommand(over, { type: "TIMEOUT", seat: 0, turnId: over.turnId }))).toEqual(["wrong_phase"]);
  });

  it("R13 a timeout on the last tile ends the round like a play", () => {
    const last = playing({ hands: ["3-0", "6-6", "4-5", "1-1"], line: "2-3", turn: 0, turnId: 4 });
    const result = applyClassicCommand(last, { type: "TIMEOUT", seat: 0, turnId: 4 });
    expect(result.events.map((e) => e.type)).toEqual(["PLAYED", "ROUND_ENDED"]);
    expect(result.state.phase).toMatchObject({ kind: "roundOver", result: { kind: "out", winner: 0, gain: 23 } });
  });

  it("R13 on a state no game can reach (the seat to move has no legal play) a timeout is refused, never thrown", () => {
    const stuck = playing({ hands: ["2-2", "5-5", "1-6", "6-6"], line: "3-4", turn: 0, turnId: 10 });
    const result = applyClassicCommand(stuck, { type: "TIMEOUT", seat: 0, turnId: 10 });
    expect(errorCodes(result)).toEqual(["no_legal_play"]);
    expect(result.state).toBe(stuck);
  });
});

describe("command boundary", () => {
  const state = playing({ hands: ["4-1 2-2", "5-5", "1-6", "6-6"], line: "3-4", turn: 0, turnId: 10 });
  const good = { type: "PLAY", seat: 0, turnId: 10, tile: { side1: 4, side2: 1 }, end: "right" };

  it("a well-formed PLAY with extra fields is accepted and the extras are ignored", () => {
    expect(applyClassicCommand(state, { ...good, extra: "ignored", tile: { ...good.tile, colour: "red" } }).errors).toEqual([]);
  });

  it("anything that is not a valid PLAY, TIMEOUT or NEXT_ROUND is refused with invalid_command, never thrown", () => {
    const bad: unknown[] = [
      undefined,
      null,
      42,
      "PLAY",
      [],
      {},
      { type: "play" },
      { ...good, type: "PASS" },
      { ...good, seat: 4 },
      { ...good, seat: -1 },
      { ...good, seat: 1.5 },
      { ...good, seat: "0" },
      { ...good, turnId: -1 },
      { ...good, turnId: 10.5 },
      { ...good, turnId: "10" },
      { ...good, turnId: Number.MAX_SAFE_INTEGER + 1 },
      { ...good, tile: undefined },
      { ...good, tile: null },
      { ...good, tile: { side1: 7, side2: 1 } },
      { ...good, tile: { side1: 4, side2: -1 } },
      { ...good, tile: { side1: "4", side2: 1 } },
      { ...good, tile: { side1: 4 } },
      { ...good, end: "middle" },
      { ...good, end: undefined },
      { type: "TIMEOUT", turnId: 10 },
      { type: "TIMEOUT", seat: 0 },
      { type: "TIMEOUT", seat: 9, turnId: 10 }
    ];
    for (const input of bad) {
      const result = applyClassicCommand(state, input);
      expect(errorCodes(result), JSON.stringify(input)).toEqual(["invalid_command"]);
      expect(result.state).toBe(state);
      expect(result.events).toEqual([]);
    }
  });

  it("turnId 0 is a valid turn number at the boundary", () => {
    const first = playing({ hands: ["4-1 2-2", "5-5", "1-6", "6-6"], line: "3-4", turn: 0, turnId: 0 });
    expect(applyClassicCommand(first, { ...good, turnId: 0 }).errors).toEqual([]);
  });
});
