import { describe, expect, it } from "vitest";

import { createSeededRng } from "../../src/multiplayer/determinism";
import { chooseMove, classicBotView, classicPlayerSnapshot, type ClassicBotView, type ClassicState, type Play } from "../../src/classic";
import { roundSwing, sampleHands } from "../../src/classic/bot/hard";
import { key, pipFlags, playing, type PlayingFixture } from "./fixtures";

/**
 * `hard` (03. daļa): iespējamo pretinieku roku izloze + izspēle ar `normal` visiem.
 * Izlozei jāsakrīt ar visu, ko bots zina; gājienam jābūt atkārtojamam no sēklas.
 */

const noDice = (): number => {
  throw new Error("no randomness expected here");
};

function viewOf(state: ClassicState): ClassicBotView {
  const seat = state.phase.kind === "playing" ? state.phase.turn : 0;
  const view = classicBotView(classicPlayerSnapshot(state, seat));
  if (view === undefined) throw new Error("the seat to move has no view");
  return view;
}

const viewAt = (fixture: PlayingFixture): ClassicBotView => viewOf(playing(fixture));

const said = (play: Play): string => `${play.tile.side1}-${play.tile.side2} ${play.end}`;

const ALL = pipFlags("0 1 2 3 4 5 6");

describe("hard bot: possible hands of the others", () => {
  // Vieta 1 izlaida uz 4 un 6, vieta 3 uz 0. Virknē 6 kauliņi, man 5, pārējiem 6 + 5 + 6.
  const view = viewAt({
    hands: ["0-0 1-2 3-3 5-6 0-5", "1-1 2-2 3-5 0-3 1-3 0-2", "0-1 2-6 4-4 4-6 6-6", "2-4 3-4 1-4 2-5 5-5 1-6"],
    line: "1-5 5-4 4-0 0-6 6-3 3-2",
    turn: 0,
    passedOn: ["", "4 6", "", "0"]
  });

  it("deal every unseen tile exactly once, with each seat's tile count, and keep my hand as it is", () => {
    const rng = createSeededRng("sample-shape");
    const lineKeys = view.line.tiles.map((p) => key({ side1: p.left, side2: p.right }));
    for (let i = 0; i < 200; i += 1) {
      const hands = sampleHands(view, rng);
      if (hands === undefined) throw new Error("no sample");
      expect(hands[0]).toEqual(view.hand);
      expect(hands.map((h) => h.length)).toEqual([...view.handCounts]);
      const all = [...hands.flat().map(key), ...lineKeys].sort();
      expect(new Set(all).size).toBe(28);
    }
  });

  it("never give a seat a number it passed on", () => {
    const rng = createSeededRng("sample-passes");
    for (let i = 0; i < 200; i += 1) {
      const hands = sampleHands(view, rng)!;
      expect(hands[1].some((t) => [4, 6].includes(t.side1) || [4, 6].includes(t.side2))).toBe(false);
      expect(hands[3].some((t) => t.side1 === 0 || t.side2 === 0)).toBe(false);
    }
  });

  it("vary from sample to sample: a tile nobody is ruled out for lands with every seat that has room", () => {
    const rng = createSeededRng("sample-vary");
    const holders = new Set<number>();
    for (let i = 0; i < 200; i += 1) {
      holders.add(sampleHands(view, rng)!.findIndex((h) => h.some((t) => key(t) === "1-1")));
    }
    expect([...holders].sort()).toEqual([1, 2, 3]);
  });

  it("deal like a shuffled deck when nobody passed: each seat gets a tile in proportion to its room", () => {
    const open = viewAt({
      hands: ["0-0 1-2 3-3 5-6 0-5", "1-1 2-2 3-5 0-3", "1-3 0-2 0-1 2-6 4-4 4-6 6-6", "2-4 3-4 1-4 2-5 5-5 1-6"],
      line: "1-5 5-4 4-0 0-6 6-3 3-2",
      turn: 0
    });
    const rng = createSeededRng("sample-uniform");
    const counts = [0, 0, 0, 0];
    for (let i = 0; i < 3000; i += 1) {
      const holder = sampleHands(open, rng)!.findIndex((h) => h.some((t) => key(t) === "1-1"));
      counts[holder] = (counts[holder] ?? 0) + 1;
    }
    // Vietām 1, 2, 3 ir 4, 7 un 6 vietas no 17.
    expect(counts[1]! / 3000).toBeCloseTo(4 / 17, 1);
    expect(counts[2]! / 3000).toBeCloseTo(7 / 17, 1);
    expect(counts[3]! / 3000).toBeCloseTo(6 / 17, 1);
  });

  it("find a deal when the passes leave a single way to place the tiles", () => {
    // Vieta 1 izlaida uz 1, 2, 4, 6: no neredzētajiem tai der tikai 0-3, 3-5 un 5-5, un tai ir 3 kauliņi.
    const tight = viewAt({
      hands: ["0-0 1-2 3-3 5-6 0-5", "0-3 3-5 5-5", "0-1 0-2 1-1 1-3 1-4 1-6 2-2", "2-4 2-5 2-6 3-4 4-4 4-6 6-6"],
      line: "1-5 5-4 4-0 0-6 6-3 3-2",
      turn: 0,
      passedOn: ["", "1 2 4 6", "", "0"]
    });
    const rng = createSeededRng("sample-tight");
    for (let i = 0; i < 50; i += 1) {
      expect(sampleHands(tight, rng)![1].map(key).sort()).toEqual(["0-3", "3-5", "5-5"]);
    }
  });
});

describe("hard bot: sampling stays cheap", () => {
  it("in a tightly constrained real position (seed st-1283) 64 samples need under 10 000 random draws", () => {
    // Vieta 2 izlaida uz 0, 1, 2 un tai ir 7 kauliņi. Ja ierobežotākos kauliņus nedala pirmos,
    // meklēšana atkāpjas simtiem reižu (mērīts: ~560 000 izvilkumu pret ~2 700), un `hard`
    // telefonā nesaņemtos 50 ms.
    const view = viewAt({
      hands: ["0-2 0-3 0-4 0-5 1-1", "1-4 1-6 2-2 2-3 2-4", "3-3 3-4 3-5 3-6 4-4 4-5 4-6", "5-5 5-6 0-1 1-2 1-3"],
      line: "0-0 0-6 6-6 6-2 2-5 5-1",
      turn: 3,
      passedOn: ["", "", "0 1 2", ""]
    });
    const seeded = createSeededRng("cheap");
    let draws = 0;
    const counted = (): number => {
      draws += 1;
      return seeded();
    };
    for (let i = 0; i < 64; i += 1) expect(sampleHands(view, counted)).toBeDefined();
    expect(draws).toBeLessThan(10_000);
  });
});

describe("hard bot", () => {
  it("plays its only legal play at once, without rolling dice", () => {
    const view = viewAt({ hands: ["0-1 3-3", "6-6", "1-1", "2-2"], line: "5-2 2-0", turn: 0 });
    expect(chooseMove(view, "hard", noDice)).toEqual(view.plays[0]);
  });

  it("is repeatable: the same seed gives the same move", () => {
    const view = viewAt({
      hands: ["0-0 1-2 3-3 5-6 0-5", "1-1 2-2 3-5 0-3 1-3 0-2", "0-1 2-6 4-4 4-6 6-6", "2-4 3-4 1-4 2-5 5-5 1-6"],
      line: "1-5 5-4 4-0 0-6 6-3 3-2",
      turn: 0
    });
    const first = chooseMove(view, "hard", createSeededRng("hard-repeat"));
    expect(chooseMove(view, "hard", createSeededRng("hard-repeat"))).toEqual(first);
  });

  it("sees past a block that loses: it keeps the round going when blocking would likely leave it with the most pips", () => {
    // Pozīcija no īstas `normal` spēles (sēkla find-1). Gali 2/6, rokā 0-5 2-6 3-4.
    // 2-6 kreisajā galā abus galus padara par 6, un tad visi septiņi sešinieki ir virknē: neviens
    // vairs nevar likt, raunds aizsprostojas. `normal` to vērtē augstu (4. un 5. noteikums), bet
    // aizsprostotā raundā uzvar mazākā roka, un man vēl ir 12 acis. Izspēle redz, ka tas parasti
    // zaudē, un liek 2-6 labajā galā (abi gali 2), lai raunds turpinās.
    const view = viewAt({
      hands: ["4-4 4-5 5-5 0-0", "0-1 0-2 0-4 1-2", "2-2 2-3 2-4", "0-5 2-6 3-4"],
      line: "2-5 5-6 6-4 4-1 1-3 3-5 5-1 1-1 1-6 6-6 6-3 3-3 3-0 0-6",
      turn: 3,
      passedOn: ["1 3", "5 6", "0 6", ""]
    });
    expect(said(chooseMove(view, "normal", noDice))).toBe("2-6 left");
    expect(said(chooseMove(view, "hard", createSeededRng("hard-sees")))).toBe("2-6 right");
  });

  it("plays the round on in its head: here the better move only shows several turns later", () => {
    // Pozīcija no īstas `normal` spēles (sēkla find-10). Neviens no trim gājieniem raundu uzreiz
    // nebeidz. `normal` liek smago dubultnieku 5-5; izspēle redz, ka 0-2 labajā galā beigās
    // iznāk labāk.
    const view = viewAt({
      hands: ["0-4 1-2 1-3", "1-4 0-1", "0-2 4-5 5-5", "3-3 2-2 2-3 2-4"],
      line: "5-1 1-1 1-6 6-3 3-0 0-5 5-3 3-4 4-4 4-6 6-6 6-2 2-5 5-6 6-0 0-0",
      turn: 2,
      passedOn: ["", "", "", "0 5"]
    });
    expect(said(chooseMove(view, "normal", noDice))).toBe("5-5 left");
    expect(said(chooseMove(view, "hard", createSeededRng("hard-plays-on")))).toBe("0-2 right");
  });

  it("when the playouts cannot tell the plays apart, plays like normal: the first on a tie", () => {
    // Gali 4/4: 4-4 kreisajā vai labajā galā dod to pašu galdu katrā izlozē.
    const view = viewAt({ hands: ["4-4 6-6", "1-1", "2-2", "5-5"], line: "4-0 0-3 3-4", turn: 0 });
    expect(said(chooseMove(view, "hard", createSeededRng("hard-tie")))).toBe("4-4 left");
  });

  it("on a view no game can give (no possible deal), falls back to the normal move", () => {
    // Vieta 1 "izlaida" uz visiem skaitļiem, bet tai ir kauliņi: neviena izdale neder.
    const impossible = viewAt({
      hands: ["0-1 3-4 5-6", "", "1-1 2-2", "6-6"],
      line: "5-2 2-0",
      turn: 0
    });
    const lying = { ...impossible, handCounts: [3, 2, 2, 1] as const, passedOn: [impossible.passedOn[0], ALL, impossible.passedOn[2], impossible.passedOn[3]] as const };
    expect(sampleHands(lying, createSeededRng("lying"))).toBeUndefined();
    expect(chooseMove(lying, "hard", createSeededRng("lying"))).toEqual(chooseMove(lying, "normal", noDice));
  });
});

describe("hard bot: how a played-out round is scored", () => {
  // 03. daļa: "mans ieguvums mīnus pretinieku ieguvums".
  const table = { hands: [[], [], [], []], line: { tiles: [], first: 0 } } as const;

  it("my win counts as my gain, another seat's win as minus its gain, a tie as nothing", () => {
    expect(roundSwing({ kind: "out", winner: 2, gain: 20, ...table }, 2)).toBe(20);
    expect(roundSwing({ kind: "out", winner: 1, gain: 20, ...table }, 2)).toBe(-20);
    expect(roundSwing({ kind: "blocked", winner: 2, gain: 7, ...table }, 2)).toBe(7);
    expect(roundSwing({ kind: "blocked", winner: 3, gain: 7, ...table }, 2)).toBe(-7);
    expect(roundSwing({ kind: "blockedTie", ...table }, 2)).toBe(0);
  });
});
