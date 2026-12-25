import type { TreeView } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { askWords, fruitLine, growButton, headWords, ruleWords, stepRows, type TreePhase } from "../../lib/tree/treeView";

const tree = (step: TreeView["step"], playedDays: number, waiting: readonly number[] = [], playedToday = false): TreeView => ({
  step,
  playedDays,
  waiting: waiting.map((coins, nth) => ({ day: `2026122${nth + 2}`, coins })),
  playedToday
});

const NO_FRUIT = "No fruit now. Finish a game today and one grows.";
const COLLECTED = "Collected today. The next fruit grows on your next played day.";

interface Row {
  readonly state: string;
  readonly tree: TreeView;
  readonly coins: number;
  readonly phase?: TreePhase;
  readonly head: string;
  /** The button that collects, or the words in its place; nothing before the tree is planted. */
  readonly fruit: string | null;
  /** The button that grows and whether it can be pressed. */
  readonly grow: readonly [label: string, ready: boolean] | null;
}

const ROWS: readonly Row[] = [
  { state: "nothing planted, coins enough", tree: tree(0, 0), coins: 100_000, head: "Plant your tree", fruit: null, grow: ["Plant it for 100,000", true] },
  { state: "nothing planted, too few coins", tree: tree(0, 0), coins: 5_000, head: "Plant your tree", fruit: null, grow: ["5,000 of 100,000 coins", false] },
  { state: "fruit waits", tree: tree(2, 23, [3_000, 3_000, 3_000], true), coins: 812_450, head: "Sapling", fruit: "Collect 9,000", grow: ["Grow it for 700,000", true] },
  { state: "fruit of another worth after growing today", tree: tree(3, 23, [3_000, 6_000], true), coins: 0, head: "Coin Tree", fruit: "Collect 9,000", grow: ["22 more played days to grow", false] },
  { state: "no fruit, not played today", tree: tree(1, 7), coins: 300_000, head: "Seedling", fruit: NO_FRUIT, grow: ["Grow it for 300,000", true] },
  { state: "no fruit, collected today", tree: tree(4, 90, [], true), coins: 2_500_000, head: "Crown Tree", fruit: COLLECTED, grow: ["Grow it for 2,500,000", true] },
  { state: "22 days missing, and coins too: the days are told", tree: tree(3, 23, [], true), coins: 1_000, head: "Coin Tree", fruit: COLLECTED, grow: ["22 more played days to grow", false] },
  { state: "one day missing", tree: tree(3, 44), coins: 1_400_000, head: "Coin Tree", fruit: NO_FRUIT, grow: ["1 more played day to grow", false] },
  { state: "coins missing", tree: tree(3, 45), coins: 812_450, head: "Coin Tree", fruit: NO_FRUIT, grow: ["812,450 of 1,400,000 coins", false] },
  { state: "one coin missing", tree: tree(3, 45), coins: 1_399_999, head: "Coin Tree", fruit: NO_FRUIT, grow: ["1,399,999 of 1,400,000 coins", false] },
  { state: "asked", tree: tree(2, 23, [3_000]), coins: 812_450, phase: "asked", head: "Sapling", fruit: "Collect 3,000", grow: ["Grow it for 700,000", true] },
  { state: "fully grown", tree: tree(5, 214, [15_000, 15_000]), coins: 3_480_900, head: "Star Tree", fruit: "Collect 30,000", grow: null },
  { state: "the server does not answer", tree: tree(2, 23, [3_000]), coins: 812_450, phase: "failed", head: "Could not do that right now. Try again.", fruit: "Collect 3,000", grow: ["Grow it for 700,000", true] }
];

describe("the tree's words and buttons", () => {
  it.each(ROWS)("$state", ({ tree, coins, phase = "still", head, fruit, grow }) => {
    expect(headWords(tree, phase, "en")).toBe(head);
    expect(fruitLine(tree, "en")).toEqual(fruit && { words: fruit, collects: tree.waiting.length > 0 });
    expect(growButton(tree, coins, "en")).toEqual(grow && { label: grow[0], ready: grow[1] });
  });

  it("tell how it works before the first step, and the days so far after it", () => {
    expect(ruleWords(tree(0, 3), "en")).toMatch(/^Plant it once, for coins\./u);
    expect(ruleWords(tree(1, 1), "en")).toBe("1 played day so far. Each day you finish a game a fruit grows; the last 3 wait for you.");
    expect(ruleWords(tree(2, 1_234), "en")).toMatch(/^1,234 played days so far\./u);
  });

  it("ask with the price, what the step adds to a fruit, and in how many days that pays back", () => {
    expect(askWords(tree(0, 0), "en")).toBe("Plant a Seedling for 100,000 coins? It adds 1,000 coins to each played day, so it pays back in 100 played days. This cannot be undone.");
    expect(askWords(tree(3, 45), "en")).toBe("Grow it into a Crown Tree for 1,400,000 coins? It adds 4,000 coins to each played day, so it pays back in 350 played days. This cannot be undone.");
    expect(askWords(tree(5, 90), "en")).toBeNull();
  });
});

describe("the five steps", () => {
  const rows = (view: TreeView) => stepRows(view, "en").map(({ state, name, needs, perDay, mark, payback }) => [state, name, needs, perDay, mark, payback]);

  it("tell what is behind, what stands, what comes next and what later", () => {
    expect(rows(tree(2, 23))).toEqual([
      ["grown", "Seedling", null, "1,000 a played day", "Grown", null],
      ["now", "Sapling", null, "3,000 a played day", "Now", null],
      ["next", "Coin Tree", null, "6,000 a played day", "700,000", "pays back in 234 played days"],
      ["later", "Crown Tree", "needs 45 days", "10,000 a played day", "1,400,000", "pays back in 350 played days"],
      ["later", "Star Tree", "needs 90 days", "15,000 a played day", "2,500,000", "pays back in 500 played days"]
    ]);
  });

  it("need no days any more once they are played, and none at all when the step is bought", () => {
    const needs = (view: TreeView) => stepRows(view, "en").map((row) => row.needs);
    expect(needs(tree(0, 0))).toEqual([null, "needs 7 days", "needs 21 days", "needs 45 days", "needs 90 days"]);
    expect(needs(tree(0, 45))).toEqual([null, null, null, null, "needs 90 days"]);
    expect(needs(tree(5, 0))).toEqual([null, null, null, null, null]);
  });
});
