import { fives } from "@domino-poker/core/classic";
import { createSeededRng } from "@domino-poker/core/multiplayer";
import { describe, expect, it } from "vitest";

import type { LineBox, Spot } from "../../lib/classic/layoutLine";
import { DESKTOP, phonePlaces } from "../../lib/classic/tableLayout";
import { CLEARANCE, endAt, gapFor, layoutFives, type FivesLayout } from "../../lib/fives/layoutFives";

/** Whole rounds on a computer's and a phone's table, looked at after every tile. */

type Laid = readonly fives.LaidTile[];

const ROUNDS = 100;
/** `middle`: the tiles at the end of half the rounds are at least so large. None is ever smaller than Classic's smallest. */
const TABLES = { computer: { box: DESKTOP.line, middle: 38.8 }, phone: { box: phonePlaces(390, 844).line, middle: 20.9 } };
const EPS = 1e-6;

/** Half the rounds sensible play, a quarter any legal play, a quarter with everybody on one arm as long as they can. */
const BOTS = ["normal", "normal", "random", "oneArm"] as const;

function moveOf(view: fives.FivesBotView, bot: (typeof BOTS)[number], random: () => number): fives.FivesPlay {
  if (bot === "normal") return fives.normalMove(view);
  const right = view.plays.filter(({ end }) => end === "right");
  const from = bot === "oneArm" && right.length > 0 ? right : view.plays;
  return from[Math.floor(random() * from.length)]!;
}

/** The table at the end of a round. No round alone reaches a target of 300, so it goes on until nobody can play. */
function roundOf(n: number): Laid {
  const started = fives.startFivesMatch({ seed: `line-${n}`, target: 300 });
  if (!started.ok) throw new Error(started.errors[0]?.message);
  const random = createSeededRng(`line-${n}`);
  let { state } = started;
  while (state.phase.kind === "playing") {
    const seat = state.phase.turn;
    const move = moveOf(fives.fivesBotView(fives.fivesPlayerSnapshot(state, seat))!, BOTS[n % BOTS.length]!, random);
    state = fives.applyFivesCommand(state, { type: "PLAY", seat, turnId: state.turnId, ...move }).state;
  }
  return state.phase.result.laid;
}

interface Rect {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

function rectOf({ cx, cy, lying }: Spot, tile: number): Rect {
  const [w, h] = lying ? [tile, tile / 2] : [tile / 2, tile];
  return { x0: cx - w, x1: cx + w, y0: cy - h, y1: cy + h };
}

const inside = (r: Rect, box: LineBox): boolean => r.x0 >= box.x0 - EPS && r.x1 <= box.x1 + EPS && r.y0 >= box.y0 - EPS && r.y1 <= box.y1 + EPS;
const apart = (a: Rect, b: Rect, room: number): boolean => Math.max(a.x0 - b.x1, b.x0 - a.x1, a.y0 - b.y1, b.y0 - a.y1) >= room - EPS;
const spinnerOf = (laid: Laid): number => laid.findIndex(({ near, far }) => near === far);
const lastOn = (laid: Laid, arm: fives.Arm): number => laid.map((one) => one.arm).lastIndexOf(arm);
/** The tile an arm goes on from, worked out from the arms alone. */
const ownerOf = (laid: Laid, arm: fives.Arm): number => (lastOn(laid, arm) >= 0 ? lastOn(laid, arm) : arm === "left" || arm === "right" ? 0 : spinnerOf(laid));

/** The centres of a tile's two halves, with their numbers. */
function halvesOf({ spots, tile }: FivesLayout, index: number) {
  const { cx, cy, lying, first, second } = spots[index]!;
  const [dx, dy] = lying ? [tile / 2, 0] : [0, tile / 2];
  return [
    { x: cx - dx, y: cy - dy, pip: first },
    { x: cx + dx, y: cy + dy, pip: second }
  ];
}

type Point = Pick<ReturnType<typeof halvesOf>[number], "x" | "y">;
const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);
/** Two halves that touch: one tile apart and the gap, or half a tile to the side where one of them is a double's. */
const reach = (tile: number): number => tile * 1.12 + gapFor(tile);

function wrongTiles(laid: Laid, layout: FivesLayout, box: LineBox): string[] {
  const { tile, spots } = layout;
  const rects = spots.map((spot) => rectOf(spot, tile));
  return rects.flatMap((rect, i) => {
    const wrong = inside(rect, box) ? [] : [`tile ${i} is outside`];
    if (i === 0) return wrong;
    const owner = ownerOf(laid.slice(0, i), laid[i]!.arm!);
    const close = rects.slice(0, i).flatMap((other, j) => (apart(rect, other, j === owner ? gapFor(tile) : CLEARANCE * tile) ? [] : [`tile ${i} is too close to ${j}`]));
    const pairs = halvesOf(layout, i).flatMap((a) => halvesOf(layout, owner).map((b) => ({ far: distance(a, b), same: a.pip === b.pip })));
    const least = Math.min(...pairs.map(({ far }) => far));
    const touches = least <= reach(tile) && pairs.some(({ far, same }) => same && far <= least + EPS);
    return [...wrong, ...close, ...(touches ? [] : [`tile ${i} does not touch ${owner} with the same number`])];
  });
}

function wrongEnds(laid: Laid, layout: FivesLayout, box: LineBox): string[] {
  const { tile, spots, slots } = layout;
  const arms = fives.ARMS.filter((arm) => slots[arm] !== undefined);
  const places = arms.map((arm) => rectOf(slots[arm]!, tile));
  const open = Object.keys(fives.openEnds(laid));
  const wrong = arms.join() === open.join() ? [] : [`places at ${arms.join()}, open ends ${open.join()}`];
  return [
    ...wrong,
    ...places.flatMap((place, i) => {
      const taken = [...spots.map((spot) => rectOf(spot, tile)), ...places.slice(0, i)].some((other) => !apart(place, other, gapFor(tile)));
      const end = endAt(layout, laid, arms[i]!);
      const isInHalf = inside({ x0: end.x - tile / 2, x1: end.x + tile / 2, y0: end.y - tile / 2, y1: end.y + tile / 2 }, { ...box, ...place });
      const isNear = halvesOf(layout, ownerOf(laid, arms[i]!)).some((half) => distance(half, end) <= reach(tile));
      return [...(inside(place, box) ? [] : [`the place at ${arms[i]} is outside`]), ...(taken ? [`the place at ${arms[i]} is taken`] : []), ...(isInHalf && isNear ? [] : [`the number at ${arms[i]} is not against its arm`])];
    })
  ];
}

describe("layoutFives", () => {
  for (const [name, { box, middle }] of Object.entries(TABLES)) {
    it(`on a ${name}: no tile moves when a new one is laid, and none overlaps, leaves the table or gets too small, in ${ROUNDS} rounds`, () => {
      const wrong: string[] = [];
      const sizes: number[] = [];
      for (let n = 0; n < ROUNDS; n++) {
        const round = roundOf(n);
        let before: FivesLayout | null = null;
        for (let count = 1; count <= round.length; count++) {
          const laid = round.slice(0, count);
          const now = layoutFives(laid, box);
          const says = [...wrongTiles(laid, now, box), ...wrongEnds(laid, now, box)];
          if (before !== null && now.tile > before.tile) says.push("the tiles grew");
          if (before !== null && now.tile === before.tile && JSON.stringify(now.spots.slice(0, -1)) !== JSON.stringify(before.spots)) says.push("a tile moved");
          wrong.push(...says.map((one) => `round ${n}, ${count} tiles: ${one}`));
          before = now;
        }
        sizes.push(before!.tile);
      }
      expect(wrong).toEqual([]);
      sizes.sort((a, b) => a - b);
      expect(sizes[0]).toBeGreaterThanOrEqual(box.minTile);
      expect(sizes[ROUNDS / 2]).toBeGreaterThanOrEqual(middle);
    }, 60_000);
  }

  it("turns the arms clockwise, so that each has a corner of its own", () => {
    const one = (arm: fives.Arm | null, near: fives.LaidTile["near"], far: fives.LaidTile["far"]): fives.LaidTile => ({ arm, near, far, seat: 0 });
    const { spots, slots } = layoutFives([one(null, 5, 5), one("left", 5, 1), one("right", 5, 4), one("up", 5, 0), one("down", 5, 2)], DESKTOP.line);
    const { cx } = spots[0]!;
    expect([slots.up!.cx > cx, slots.down!.cx < cx]).toEqual([true, true]);
  });

  it("names no places on an empty table", () => {
    expect(layoutFives([], DESKTOP.line)).toEqual({ tile: DESKTOP.line.maxTile, spots: [], slots: {} });
  });

  it("says who laid each tile", () => {
    const laid = roundOf(3);
    expect(layoutFives(laid, DESKTOP.line).spots.map(({ seat }) => seat)).toEqual(laid.map(({ seat }) => seat));
  });

  it("refuses a box with no room for a tile", () => {
    expect(() => layoutFives(roundOf(0), { x0: 0, y0: 0, x1: 1, y1: 1, maxTile: 4, minTile: 2 })).toThrow(RangeError);
  });
});
