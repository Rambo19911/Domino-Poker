import { REVIEW_ENGINE_VERSION } from "@domino-poker/analyst/gameAnalysis";
import { positionSchema, puzzleSchema, tilesToChoose, type Puzzle } from "@domino-poker/analyst/puzzleShape";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { arrangeStock, bringStock, readPuzzles, readStock, stockText } from "../../src/puzzles/stock.js";
import { PuzzleStore } from "../../src/storage/PuzzleStore.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { somePuzzle } from "./somePuzzle.js";

interface Wanted {
  readonly kind?: "lead" | "answer";
  /** From 2 to 7. */
  readonly tiles?: number;
  readonly why?: "easyToBeat" | "opponentHelped" | "aceLedInVain";
}

const REASONS = {
  easyToBeat: { kind: "easyToBeat", beaters: 4, better: 1 },
  opponentHelped: { kind: "opponentHelped", seat: 2, needed: 1, withTrick: true, makes: 0.75, bestMakes: 0.5 },
  aceLedInVain: { kind: "aceLedInVain", ace: { side1: 6, side2: 6 }, holds: 0.25 }
};

/** A puzzle with so many tiles to choose from, the first of them the best. */
function puzzleOf(n: number, { kind = "lead", tiles = 3, why = "easyToBeat" }: Wanted = {}): Puzzle {
  const { decision } = somePuzzle(n);
  const hand = Array.from({ length: tiles }, (_, side2) => ({ side1: 0, side2 }));
  const table = kind === "lead" ? [] : [{ seat: 3, tile: { side1: 1, side2: 2 }, declaredNumber: 1 }];
  const worse = { points: 1, ahead: 1, makesBid: 0.5, takesTrick: 0.5 };
  return puzzleSchema.parse({
    id: n.toString(16).padStart(16, "0"),
    decision: positionSchema.parse({ ...decision, hand, table, legal: hand.map((tile) => ({ tile, declaredNumber: tile.side2 })) }),
    options: hand.map((_, move) => (move === 0 ? { ...worse, ahead: 9 } : worse)),
    best: 0,
    reasons: hand.map((_, move) => (move === 0 ? [] : [REASONS[why], ...(move === 1 && why === "aceLedInVain" ? [REASONS.opponentHelped] : [])]))
  });
}

const kindOf = ({ decision }: Puzzle): string => (decision.table.length % 4 > 0 ? "answer" : "lead");
const isTold = (kind: string) => (puzzle: Puzzle) => puzzle.reasons.flat().some((reason) => reason.kind === kind);
const threeAlike = (seen: readonly string[]): string[] => seen.filter((one, n) => n >= 2 && one === seen[n - 1] && one === seen[n - 2]);
const daysOf = (stock: ReturnType<typeof arrangeStock>) => stock.filter(({ practice }) => !practice).map(({ puzzle }) => puzzle);

/** As bots give them: one of three is an answer, and nearly all of these have two tiles; of ten one has only the help to tell. */
const made = Array.from({ length: 300 }, (_, n) => {
  const why = n % 10 === 9 ? "opponentHelped" : n % 8 === 1 ? "aceLedInVain" : "easyToBeat";
  return puzzleOf(n + 1, n < 100 ? { kind: "answer", tiles: 2, why } : { tiles: 3 + (Math.floor(n / 50) % 4), why });
});

describe("a stock in its order", () => {
  it("has so many for the days, and all others for practice; none is lost, none comes twice", () => {
    const stock = arrangeStock(made, 240);
    expect(daysOf(stock)).toHaveLength(240);
    expect(stock.map(({ puzzle }) => puzzle.id).sort()).toEqual(made.map(({ id }) => id).sort());
    expect(arrangeStock(made, 240)).toEqual(stock);
  });

  it("a day never gets one whose tiles are told apart only by the help to another", () => {
    const days = daysOf(arrangeStock(made, 270));
    expect(days.filter(({ reasons }) => reasons.flat().every(({ kind }) => kind === "opponentHelped"))).toEqual([]);
    // Among other reasons it does no harm.
    expect(days.some(isTold("opponentHelped"))).toBe(true);
    expect(() => arrangeStock(made, 271)).toThrow("270");
  });

  it("three in a row are never all leads, all answers, or all with as many tiles", () => {
    const days = daysOf(arrangeStock(made, 240)).slice(21);
    for (const seen of [days.map(kindOf), days.map(({ decision }) => String(tilesToChoose(decision)))]) {
      expect(threeAlike(seen)).toEqual([]);
    }
    // Where there are no answers, the tiles alone are to be told apart.
    const leads = Array.from({ length: 60 }, (_, n) => puzzleOf(n + 1, { tiles: n < 30 ? 3 : 4 }));
    expect(threeAlike(daysOf(arrangeStock(leads, 60)).map(({ decision }) => String(tilesToChoose(decision))))).toEqual([]);
  });

  it("the last days are like the first ones", () => {
    const mixed = Array.from({ length: 141 }, (_, n) => puzzleOf(n + 1, { tiles: n < 30 ? 6 : n < 60 ? 4 : 3 }));
    const days = daysOf(arrangeStock(mixed, 141)).slice(21);
    const sixIn = (part: readonly Puzzle[]) => part.filter(({ decision }) => tilesToChoose(decision) === 6).length;
    expect(Math.abs(sixIn(days.slice(0, 60)) - sixIn(days.slice(60)))).toBeLessThan(5);
  });

  it("answers that are too few to part all the leads are not used up early", () => {
    const few = Array.from({ length: 421 }, (_, n) => puzzleOf(n + 1, n < 100 ? { kind: "answer", tiles: 2 } : { tiles: 3 + (n % 4) }));
    const days = daysOf(arrangeStock(few, 421)).slice(21);
    const quarters = [0, 1, 2, 3].map((nth) => days.slice(100 * nth, 100 * (nth + 1)).filter((puzzle) => kindOf(puzzle) === "answer").length);
    expect(Math.max(...quarters) - Math.min(...quarters), String(quarters)).toBeLessThan(8);
    expect(threeAlike(days.map(({ decision }) => String(tilesToChoose(decision))))).toEqual([]);
  });

  it("in the first week there is a tile that looks sure and is not, on more than one day, and never a choice of two", () => {
    const days = daysOf(arrangeStock(made, 240));
    const week = days.slice(0, 21);
    expect(week.filter(({ decision }) => tilesToChoose(decision) < 3)).toEqual([]);
    const traps = week.flatMap((puzzle, n) => (isTold("aceLedInVain")(puzzle) ? [n] : []));
    expect(traps.length).toBeLessThanOrEqual(7);
    expect(new Set(traps.map((n) => Math.floor(n / 3))).size).toBeGreaterThanOrEqual(4);
    expect(new Set(traps.map((n) => n % 3)).size).toBe(3);
    // And they are not all used up by it.
    expect(days.slice(21).some(isTold("aceLedInVain"))).toBe(true);
  });

  it("takes what there is when that is not enough for all of this", () => {
    const poor = [1, 2, 3, 4].map((n) => puzzleOf(n, { kind: "answer", tiles: 2 }));
    expect(daysOf(arrangeStock(poor, 3))).toHaveLength(3);
    const withoutTraps = Array.from({ length: 30 }, (_, n) => puzzleOf(n + 1));
    expect(daysOf(arrangeStock(withoutTraps, 30))).toHaveLength(30);
  });
});

describe("the file of a stock", () => {
  let puzzles: PuzzleStore;
  const text = stockText(arrangeStock(made, 240));

  beforeEach(() => {
    puzzles = new PuzzleStore(new SqliteStorage({ filename: ":memory:" }));
  });

  it("brought twice adds nothing the second time", async () => {
    expect(await bringStock(text, puzzles, 1)).toEqual({ brought: 300, added: 300 });
    expect(await bringStock(text, puzzles, 2)).toEqual({ brought: 300, added: 0 });
  });

  it("fills the days in its order, and keeps the others for practice", async () => {
    await bringStock(text, puzzles, 1);
    expect(await puzzles.day("20270101")).toEqual(daysOf(arrangeStock(made, 240)).slice(0, 3));
    expect(await puzzles.lasts("20270101")).toMatchObject({ daysLeft: 79 });
  });

  it("is kept with the version of the engine that worked its answers out", async () => {
    const add = vi.fn(async () => 300);
    await bringStock(text, { add }, 7);
    expect(add).toHaveBeenCalledWith(arrangeStock(made, 240), REVIEW_ENGINE_VERSION, 7);
  });

  it("is read as it was written", () => {
    expect(readStock(text)).toEqual(arrangeStock(made, 240));
    expect(readPuzzles(made.map((puzzle) => `${JSON.stringify(puzzle)}\n`).join(""))).toEqual(made);
  });

  it.each([
    ["cut off", (line: string) => line.slice(0, -20)],
    ["with an answer that cannot be", (line: string) => line.replace('"best":0', '"best":5')],
    ["that does not say whether it is for practice", (line: string) => line.replace(',"practice":false', "")]
  ])("with a line %s adds nothing, and says which line it is but nothing of what it holds", async (_what, broken) => {
    const lines = text.split("\n");
    lines[1] = broken(lines[1]!);
    const error: Error = await bringStock(lines.join("\n"), puzzles, 1).then(() => expect.unreachable(), (thrown: Error) => thrown);
    expect([error.message, error.cause]).toEqual(["Line 2 is not a puzzle of a stock.", undefined]);
    expect(await puzzles.lasts("20270101")).toEqual({ until: null, daysLeft: 0 });
  });

  it("without a puzzle is refused: it is the wrong file", async () => {
    await expect(bringStock("\n", puzzles, 1)).rejects.toThrow("no puzzle");
  });
});
