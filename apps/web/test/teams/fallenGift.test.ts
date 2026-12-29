// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { drawShut } from "../../lib/parcels/draw";
import { REST } from "../../lib/parcels/pose";
import { giftAt, letFall, MOST_GIFTS, movesIn, wayOf, type GiftWay } from "../../lib/teams/fallenGift";
import { fakePen, stubPens } from "./fakePen";

/** A gift that falls out of the crystal: from its heart to its place, where it stands, stirs once and is still. */

vi.mock("../../lib/parcels/draw", () => ({ drawShut: vi.fn() }));

const WAY: GiftWay = { from: { x: 230, y: 180 }, to: { x: 170, y: 430 }, size: 160, nth: 0 };
/** Where its foot is seen. */
const seenAt = (ms: number) => {
  const { foot, size, pose } = giftAt(ms, WAY);
  return { x: foot.x + pose.x * size, y: foot.y + pose.y * size, size };
};
const ALL_MS = 6_000;

describe("its way", () => {
  it("begins in the heart, small, and ends in its place", () => {
    const [first, last] = [seenAt(0), seenAt(ALL_MS)];
    expect([first.x, Math.round(first.y)]).toEqual([230, 180]);
    expect(first.size).toBeLessThan(WAY.size / 3);
    expect(last).toEqual({ x: 170, y: 430, size: 160 });
    expect(giftAt(ALL_MS, WAY).pose).toEqual(REST);
  });

  it("has no jump in it", () => {
    for (let ms = 8; ms < ALL_MS; ms += 8) {
      const [before, now] = [seenAt(ms - 8), seenAt(ms)];
      expect(Math.hypot(now.x - before.x, now.y - before.y), `${ms} ms`).toBeLessThan(14);
    }
  });

  it("rises a little as it is thrown out, and never falls below its place", () => {
    const heights = Array.from({ length: ALL_MS / 8 }, (_, nth) => seenAt(nth * 8).y);
    expect([Math.min(...heights) < 180, Math.max(...heights) <= 430.01]).toEqual([true, true]);
  });
});

it("has its place beside the others: all in one row about the middle, none out of the picture and none over half of another", () => {
  const picture = { width: 460, height: 486 };
  for (let of = 1; of <= MOST_GIFTS; of += 1) {
    const ways = Array.from({ length: of }, (_, nth) => wayOf(picture, 0.5, nth, of));
    const [left, right] = [Math.min(...ways.map(({ to, size }) => to.x - size / 2)), Math.max(...ways.map(({ to, size }) => to.x + size / 2))];
    expect([left >= 0, right <= 460, Math.round(left + right)], `${of}`).toEqual([true, true, 460]);
    for (const [nth, { to, size, from }] of ways.entries()) {
      expect([to.y, from], "one row, out of one heart").toEqual([ways[0]!.to.y, { x: 230, y: 243 }]);
      if (nth > 0) expect(to.x - ways[nth - 1]!.to.x).toBeGreaterThan(size / 2);
    }
  }
});

it("is drawn while it moves, once more when it stirs, and then no more; two do not stir together", () => {
  const stirs = (nth: number): number => movesIn(1_600, nth)!;
  expect([movesIn(0, 0), movesIn(500, 0), stirs(0) > 0, movesIn(1_600 + stirs(0) + 10, 0), movesIn(ALL_MS, 0)]).toEqual([0, 0, true, 0, null]);
  expect(stirs(1)).toBeGreaterThan(stirs(0) + 900);
});

describe("on its canvas", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    stubPens();
    vi.mocked(drawShut).mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  const fall = (isStill: boolean) => letFall(fakePen(), "club", {} as never, WAY, 650, isStill);
  const drawn = (): number => vi.mocked(drawShut).mock.calls.length;
  const last = () => vi.mocked(drawShut).mock.lastCall![1];

  it("falls when it is its turn, and leaves nothing that goes on", () => {
    fall(false);
    vi.advanceTimersByTime(600);
    expect(drawn()).toBe(0);
    vi.advanceTimersByTime(500);
    expect(drawn()).toBeGreaterThan(20);
    vi.advanceTimersByTime(ALL_MS);
    expect([last().foot, last().pose, vi.getTimerCount()]).toEqual([WAY.to, REST, 0]);
  });

  it("stands there at once for who wants less motion", () => {
    fall(true);
    expect([drawn(), last().foot, last().pose, vi.getTimerCount()]).toEqual([1, WAY.to, REST, 0]);
  });

  it("can be stopped in the middle, and before it began", () => {
    for (const after of [0, 900]) {
      const stop = fall(false);
      vi.advanceTimersByTime(after);
      const before = drawn();
      stop();
      vi.advanceTimersByTime(ALL_MS);
      expect([drawn() - before, vi.getTimerCount()]).toEqual([0, 0]);
    }
  });
});
