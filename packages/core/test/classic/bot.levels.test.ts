import { describe, expect, it } from "vitest";

import { createSeededRng } from "../../src/multiplayer/determinism";
import {
  applyClassicCommand,
  chooseMove,
  classicBotView,
  classicPlayerSnapshot,
  type ClassicBotView,
  type ClassicState,
  type Play
} from "../../src/classic";
import { playing, type PlayingFixture } from "./fixtures";

/**
 * Bota līmeņi (03. daļa) konkrētās, cilvēkam izlasāmās pozīcijās. Katrā `normal` pozīcijā
 * abas iespējas atšķiras tikai ar vienu noteikumu, un pareizā atbilde ir rokā otrā, tāpēc
 * bots, kas noteikumu nezina un ņem pirmo atļauto gājienu, testu neiztur.
 */

/** `normal` nedrīkst mest kauliņu: pulkstenis (R13) to lieto kodolā, kas ir deterministisks. */
const noDice = (): number => {
  throw new Error("normal must not use randomness");
};

function viewOf(state: ClassicState): ClassicBotView {
  const seat = state.phase.kind === "playing" ? state.phase.turn : 0;
  const view = classicBotView(classicPlayerSnapshot(state, seat));
  if (view === undefined) throw new Error("the seat to move has no view");
  return view;
}

const viewAt = (fixture: PlayingFixture): ClassicBotView => viewOf(playing(fixture));

const said = (play: Play): string => `${play.tile.side1}-${play.tile.side2} ${play.end}`;

describe("normal bot", () => {
  it("rule 1: plays the heavier of two tiles when nothing else tells them apart", () => {
    // Gali 5/0. 0-1 (1 acs) vai 5-6 (11 acu): abas atstāj rokā 4 dažādus skaitļus.
    const view = viewAt({ hands: ["0-1 3-4 5-6", "6-6", "1-1", "2-2"], line: "5-2 2-0", turn: 0 });
    expect(said(chooseMove(view, "normal", noDice))).toBe("5-6 left");
  });

  it("rule 2: plays a double early rather than a tile with as many pips", () => {
    // Gali 3/2. 2-4 vai 3-3 (abi 6 acis); pēc katra rokā paliek 3 dažādi skaitļi.
    const view = viewAt({ hands: ["2-4 3-3 4-1", "6-6", "1-1", "0-0"], line: "3-5 5-2", turn: 0 });
    expect(said(chooseMove(view, "normal", noDice))).toBe("3-3 left");
  });

  it("rule 3: keeps the hand varied: plays the tile that leaves more different numbers", () => {
    // Gali 1/2. Pēc 2-3 paliek 1-4 4-5 (skaitļi 1, 4, 5); pēc 1-4 paliek 2-3 4-5 (2, 3, 4, 5).
    const view = viewAt({ hands: ["2-3 1-4 4-5", "6-6", "0-0", "5-5"], line: "1-6 6-2", turn: 0 });
    expect(said(chooseMove(view, "normal", noDice))).toBe("1-4 left");
  });

  it("rule 4: blocks: leaves open a number an opponent already passed on", () => {
    // Vieta 1 izlaida uz 4. 1-4 kreisajā galā atstāj galu 4; 2-3 labajā atstāj 3.
    const view = viewAt({
      hands: ["2-3 1-4 5-5", "0-0", "6-6", "0-1"],
      line: "1-6 6-2",
      turn: 0,
      passedOn: ["", "4", "", ""]
    });
    expect(said(chooseMove(view, "normal", noDice))).toBe("1-4 left");
  });

  it("rule 5: counts: opens a number whose every other tile is on the line or in its own hand", () => {
    // Piecinieki: 2-5, 5-5, 5-0 ir virknē, 5-1, 5-4, 5-6 rokā. Pēc 3-5 gals 5 der tikai man.
    const view = viewAt({ hands: ["2-6 3-5 5-1 5-4 5-6", "6-6", "1-1", "4-4"], line: "2-5 5-5 5-0 0-3", turn: 0 });
    expect(said(chooseMove(view, "normal", noDice))).toBe("3-5 right");
  });

  it("rule 6: goes out when the last tile fits", () => {
    // Gali 4/4, rokā tikai 4-1: der abos galos, un abos tas ir iziešana.
    const state = playing({ hands: ["4-1", "6-6", "2-2", "5-5"], line: "4-0 0-3 3-4", turn: 0 });
    const move = chooseMove(viewOf(state), "normal", noDice);
    const result = applyClassicCommand(state, { type: "PLAY", seat: 0, turnId: state.turnId, ...move });
    expect(result.state.phase).toMatchObject({ kind: "roundOver", result: { kind: "out", winner: 0 } });
  });

  it("on a tie plays the first legal play, so the clock's move (R13) is always the same", () => {
    // Gali 4/4: dubultnieks 4-4 der abos galos, un abi gājieni ir vienlīdz labi.
    const view = viewAt({ hands: ["4-4 6-6", "1-1", "2-2", "5-5"], line: "4-0 0-3 3-4", turn: 0 });
    expect(view.plays.map(said)).toEqual(["4-4 left", "4-4 right"]);
    expect(said(chooseMove(view, "normal", noDice))).toBe("4-4 left");
  });

  it("never sees the opponents' tiles: the same view gives the same move whoever holds what", () => {
    const one = viewAt({ hands: ["0-1 3-4 5-6", "6-6 1-1", "2-2", "4-4"], line: "5-2 2-0", turn: 0 });
    const other = viewAt({ hands: ["0-1 3-4 5-6", "2-2 4-4", "6-6", "1-1"], line: "5-2 2-0", turn: 0 });
    expect(chooseMove(one, "normal", noDice)).toEqual(chooseMove(other, "normal", noDice));
  });
});

describe("easy bot", () => {
  const view = viewAt({ hands: ["0-1 3-4 5-6 0-6", "6-6", "1-1", "2-2"], line: "5-2 2-0", turn: 0 });

  it("plays a random legal play: the same seed gives the same play, and over many seeds every legal play comes up", () => {
    const pick = (seed: string): string => said(chooseMove(view, "easy", createSeededRng(seed)));
    expect(pick("easy-7")).toBe(pick("easy-7"));
    const seen = new Set(Array.from({ length: 200 }, (_, i) => pick(`easy-${i}`)));
    expect([...seen].sort()).toEqual(view.plays.map(said).sort());
  });

  it("each legal play comes up about equally often", () => {
    const rng = createSeededRng("easy-spread");
    const counts = new Map<string, number>();
    for (let i = 0; i < 4000; i += 1) {
      const move = said(chooseMove(view, "easy", rng));
      counts.set(move, (counts.get(move) ?? 0) + 1);
    }
    for (const count of counts.values()) expect(count / 4000).toBeCloseTo(1 / view.plays.length, 1);
  });
});
