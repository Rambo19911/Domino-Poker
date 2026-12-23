import { cup } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { cupGrid, peopleAt, playersNamed, wayOf, type CupGridView } from "../../lib/cup/grid";
import { gridLayout, SMALLEST, threadWays, type Box, type GridLayout } from "../../lib/cup/gridLayout";

import { playedCup, type PlayedUpTo } from "./played";
import { keyOf } from "../publicKey";

const gridOf = (upTo: PlayedUpTo): CupGridView => {
  const { stages, topics } = playedCup(upTo);
  return cupGrid(stages, (index) => topics[index] ?? null, null);
};
const empty = (field: number): CupGridView => gridOf({ field, drawn: 0 });
const count = (view: CupGridView): number[] => view.stages.map((stage) => stage.tables.length);

describe("the cup's grid", () => {
  it("has as many tables as the registered players fill, every one empty before the draw", () => {
    expect(count(empty(9))).toEqual([3, 1]);
    expect(count(empty(22))).toEqual([6, 2, 1]);
    expect(count(empty(64))).toEqual([16, 4, 1]);
    expect(count(empty(200))).toEqual([50, 16, 4, 1]);
    const view = empty(22);
    expect(view.stages.flatMap((stage) => stage.tables).every((table) => table.seats === null)).toBe(true);
    expect(view.threads.every((thread) => thread.kind === "plan" && thread.players.length === 0)).toBe(true);
    expect(view.champion).toBeNull();
  });

  it("before the draw every table leads to one of the next stage, and every table of it is reached", () => {
    for (const field of [9, 22, 64, 100, 200]) {
      const view = empty(field);
      for (const [index, stage] of view.stages.slice(1).entries()) {
        const into = view.threads.filter((thread) => thread.from.stage === index);
        expect(into).toHaveLength(view.stages[index]!.tables.length);
        const reached = new Set(into.map((thread) => (thread.to === "champion" ? 0 : thread.to.no)));
        expect([...reached].sort((a, b) => a - b)).toEqual(stage.tables.map((table) => table.no));
      }
    }
  });

  it("fills the cards of the drawn stage and leaves the later ones empty; a done table is ready for the next draw", () => {
    const view = gridOf({ field: 22, drawn: 1, done: 2 });
    const [heats, next] = view.stages;
    expect(heats!.tables.map((table) => table.seats?.length)).toEqual([4, 4, 4, 4, 4, 4]);
    expect(heats!.tables.flatMap(peopleAt)).toHaveLength(22);
    expect(next!.tables.every((table) => table.seats === null)).toBe(true);
    expect(view.threads.filter((thread) => thread.from.stage === 0).map((thread) => thread.kind)).toEqual(["ready", "ready", "plan", "plan", "plan", "plan"]);
  });

  it("once the next stage is drawn, its threads are the ways its players came, and no others", () => {
    const view = gridOf({ field: 22, drawn: 2 });
    const taken = view.threads.filter((thread) => thread.from.stage === 0);
    expect(taken.every((thread) => thread.kind === "taken")).toBe(true);
    expect(taken.flatMap((thread) => thread.players).sort()).toEqual(view.stages[1]!.tables.flatMap(peopleAt).sort());
    for (const thread of taken) {
      const from = view.stages[0]!.tables[thread.from.no - 1]!;
      expect(thread.players.every((each) => peopleAt(from).includes(each))).toBe(true);
    }
  });

  it("ends at the champion when the final is played", () => {
    const view = gridOf({ field: 22, drawn: 3, done: 1 });
    expect(view.champion).toMatchObject({ u: keyOf("p1") });
    expect(view.threads.at(-1)).toMatchObject({ to: "champion", kind: "taken", players: [keyOf("p1")] });
  });

  it("lights the whole way of a player who is searched for", () => {
    const view = gridOf({ field: 22, drawn: 3, done: 1 });
    const way = wayOf(view, playersNamed(view, "player 1"));
    expect([...wayOf(view, new Set([keyOf("p1")]))]).toEqual(["0/1", "1/1", "2/1", "taken:0/1>1/1", "taken:1/1>2/1", "taken:2/1>champion", "champion"]);
    expect(way.size).toBeGreaterThan(7);
    expect(wayOf(view, playersNamed(view, " ")).size).toBe(0);
    expect(wayOf(view, playersNamed(view, "nobody")).size).toBe(0);
  });
});

const tablesOf = (field: number): number[] => cup.plan(field).map((stage) => stage.tables);
const boxes = (layout: GridLayout): Box[] => [...layout.blocks.flatMap((block) => block.cards), layout.champion];
const overlap = (a: Box, b: Box): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe("where the grid's cards stand", () => {
  const PLACES = [
    [1320, 560],
    [960, 480],
    [700, 460]
  ] as const;

  it("every field fits the width, inside the height it says, and no two cards touch", () => {
    for (const [width, height] of PLACES) {
      for (let field = 9; field <= 200; field += 1) {
        const layout = gridLayout(tablesOf(field), width, height);
        const all = boxes(layout);
        expect(all).toHaveLength(tablesOf(field).reduce((sum, tables) => sum + tables, 1));
        for (const box of all) {
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.x + box.w).toBeLessThanOrEqual(width);
          expect(box.y).toBeGreaterThanOrEqual(0);
          expect(box.y + box.h).toBeLessThanOrEqual(layout.height);
          expect(box.w).toBeGreaterThanOrEqual(SMALLEST);
        }
        if (field % 25 === 0) {
          expect(all.some((box, index) => all.slice(index + 1).some((other) => overlap(box, other)))).toBe(false);
        }
      }
    }
  });

  it("draws the cards smaller the more tables there are, and needs no scrolling for 200 players on a computer", () => {
    const sides = [9, 40, 100, 200].map((field) => gridLayout(tablesOf(field), 1320, 560).blocks[0]!.cards[0]!.w);
    expect([...sides].sort((a, b) => b - a)).toEqual(sides);
    expect(sides[0]).toBeGreaterThan(sides[3]! * 1.5);
    expect(gridLayout(tablesOf(200), 1320, 560).height).toBe(560);
  });

  it("the threads run beside the cards and never over one", () => {
    for (const field of [9, 22, 101, 200]) {
      const view = gridOf({ field, drawn: 9 });
      const layout = gridLayout(count(view), 1320, 560);
      const inside = (box: Box, point: { x: number; y: number }): boolean =>
        point.x > box.x + 1 && point.x < box.x + box.w - 1 && point.y > box.y + 1 && point.y < box.y + box.h - 1;
      const ways = threadWays(view, layout);
      expect(ways.size).toBe(view.threads.length);
      const all = boxes(layout);
      for (const way of ways.values()) {
        expect(way.some((point) => all.some((box) => inside(box, point)))).toBe(false);
      }
    }
  });
});
