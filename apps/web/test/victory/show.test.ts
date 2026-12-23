// @vitest-environment happy-dom
import { mulberry32 } from "@domino-poker/engine";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { coinRain } from "../../lib/victory/effects/coinRain";
import { fireworks } from "../../lib/victory/effects/fireworks";
import { championLaurel, finalistLaurel } from "../../lib/victory/effects/laurel";
import { plain } from "../../lib/victory/effects/plain";
import type { VictoryFx } from "../../lib/victory/effects/victoryFx";
import { VictoryShow } from "../../lib/victory/show";
import { holdClock, stubPen } from "../slam/table";

/** What each celebration draws, with a clock and a screen that are the test's. */

vi.mock("../../lib/slam/coin", () => ({ loadCoins: async () => undefined, drawCoin: (pen: CanvasRenderingContext2D) => pen.drawImage(null as never, 0, 0) }));

vi.mock("../../lib/victory/effects/laurelArt", () => ({
  LEAF_KINDS: 4,
  loadLaurel: async () => undefined,
  drawLeaf: (pen: CanvasRenderingContext2D) => pen.drawImage(null as never, 0, 0),
  drawWreath: (pen: CanvasRenderingContext2D) => pen.drawImage(null as never, 0, 0)
}));

const COMPUTER = { width: 1920, height: 1080 };
const PHONE = { width: 390, height: 844 };
const FRAME = 1000 / 60;

let pictures: ReturnType<typeof stubPen>;

function stage({ width, height }: typeof COMPUTER, fx: VictoryFx, isSteady = false) {
  const [scene, avatar, canvas, flash] = ["div", "div", "canvas", "div"].map((tag) => document.createElement(tag));
  vi.spyOn(canvas!, "offsetWidth", "get").mockReturnValue(width);
  vi.spyOn(canvas!, "offsetHeight", "get").mockReturnValue(height);
  vi.spyOn(canvas!, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, width, height));
  vi.spyOn(avatar!, "getBoundingClientRect").mockReturnValue(new DOMRect(width / 2 - 88, height * 0.44 - 88, 176, 176));
  const screen = { scene: scene!, avatar: avatar!, canvas: canvas as HTMLCanvasElement, pen: pictures.pen, flash: flash! };
  return { ...screen, show: new VictoryShow(screen, fx, isSteady, mulberry32(7)) };
}

/** Plays it whole; what each picture drew, how bright its flash was, and how far it was shaken. */
function watch(on: ReturnType<typeof stage>, ms: number) {
  on.show.play();
  return Array.from({ length: Math.ceil(ms / FRAME) }, () => {
    pictures.reset();
    vi.advanceTimersByTime(FRAME);
    return { drawn: pictures.drawn(), flash: Number(on.flash.style.opacity || 0), shaken: Math.abs(Number(/translate\((-?[\d.e-]+)px/u.exec(on.scene.style.transform)?.[1] ?? 0)) + Math.abs(Number(/, (-?[\d.e-]+)px\)/u.exec(on.scene.style.transform)?.[1] ?? 0)) };
  });
}

const most = (numbers: readonly number[]): number => Math.max(...numbers);

beforeEach(() => {
  holdClock();
  pictures = stubPen();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe.each([
  { fx: coinRain },
  { fx: fireworks },
  { fx: plain },
  { fx: finalistLaurel },
  { fx: championLaurel }
])("$fx.id", ({ fx }) => {
  it("is enjoyed for five to six seconds, and is full until close to its end", () => {
    expect(fx.ms).toBeGreaterThanOrEqual(5_000);
    expect(fx.ms).toBeLessThanOrEqual(6_000);
    const seen = watch(stage(COMPUTER, fx), fx.ms).map(({ drawn }) => drawn);
    expect(seen.slice(0, Math.floor((fx.ms * 0.85) / FRAME)).filter((drawn) => drawn === 0).length).toBeLessThan(3);
    // From two seconds to three quarters of it, no half second has only a little left in the air.
    const halves = Array.from({ length: Math.floor((fx.ms * 0.75) / 500) }, (_, nth) => most(seen.slice(Math.floor((nth * 500) / FRAME), Math.floor(((nth + 1) * 500) / FRAME))));
    expect(Math.min(...halves.slice(4)) / most(halves)).toBeGreaterThan(0.25);
  });

  it("flashes no more than three times in a second, and never brighter than is safe", () => {
    const flashes = watch(stage(COMPUTER, fx), fx.ms).map(({ flash }) => flash);
    expect(most(flashes)).toBeLessThanOrEqual(0.42);
    const starts = flashes.flatMap((light, nth) => (light > (flashes[nth - 1] ?? 0) ? [nth * FRAME] : []));
    for (const start of starts) expect(starts.filter((at) => at >= start && at < start + 1000).length).toBeLessThanOrEqual(3);
  });

  it("does not shake for who wants the screen steady, and shakes a phone less", () => {
    const shaken = (size: typeof COMPUTER, isSteady: boolean): number => most(watch(stage(size, fx, isSteady), fx.ms).map((picture) => picture.shaken));
    expect(shaken(COMPUTER, true)).toBe(0);
    expect(shaken(PHONE, false)).toBeLessThanOrEqual(shaken(COMPUTER, false) * 0.61);
  });

  it("leaves nothing behind when it is ended in the middle", () => {
    const on = stage(COMPUTER, fx);
    watch(on, 700);
    on.show.end();
    expect([vi.getTimerCount(), on.canvas.width, on.scene.style.transform, on.flash.getAttribute("style")]).toEqual([0, 0, "", null]);
  });

  it("is one full picture that does not move for who wants less motion", async () => {
    const on = stage(COMPUTER, fx);
    pictures.reset();
    await on.show.still();
    expect(pictures.drawn()).toBeGreaterThan(10);
    expect([vi.getTimerCount(), on.flash.style.opacity, on.scene.style.transform]).toEqual([0, "", ""]);
  });
});

describe("a phone", () => {
  it.each([coinRain, fireworks])("has half as much in the air: $id", (fx) => {
    const air = (size: typeof COMPUTER): number => watch(stage(size, fx), fx.ms).reduce((sum, { drawn }) => sum + drawn, 0);
    const share = air(PHONE) / air(COMPUTER);
    expect(share).toBeGreaterThan(0.35);
    expect(share).toBeLessThan(0.65);
  });
});
