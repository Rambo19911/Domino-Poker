// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { ScenePlayer } from "../../lib/effects/scenePlayer";
import { hidePage } from "./flights";

/** What plays a scene: the time is the page's, it ends once, and leaves nothing behind. */

const drawn: number[] = [];
const over = vi.fn();
const LASTS = 4;
const player = (draw: (time: number) => void = (time) => void drawn.push(time)): ScenePlayer => new ScenePlayer(draw, LASTS, over);
const pass = (ms: number): void => void vi.advanceTimersByTime(ms);
const last = (): number => drawn.at(-1)!;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance", "requestAnimationFrame", "cancelAnimationFrame"] });
  drawn.length = 0;
  over.mockReset();
});
afterEach(() => {
  expect(vi.getTimerCount(), "nothing goes on").toBe(0);
  hidePage(false);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("draws its first moment at once, and then goes by the clock to its end, which it tells once", () => {
  player().play();
  expect(drawn).toEqual([0]);
  pass(1_000);
  expect(last()).toBeGreaterThan(0.95);
  expect(last()).toBeLessThanOrEqual(1);
  expect(over).not.toHaveBeenCalled();
  pass(3_100);
  expect(over.mock.calls).toEqual([["whole"]]);
  expect(last()).toBeLessThanOrEqual(LASTS);
});

it("is where the sound is after a jam, and not where it stood before it", () => {
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => frames.push(frame));
  const one = player();
  one.play();
  pass(1_500);
  frames.at(-1)!(0);
  expect(drawn).toEqual([0, 1.5]);
  one.end();
  vi.unstubAllGlobals();
});

it("ends on time where no pictures come", () => {
  vi.stubGlobal("requestAnimationFrame", () => 1);
  player().play();
  pass(LASTS * 1_000);
  expect(over.mock.calls).toEqual([["whole"]]);
  vi.unstubAllGlobals();
});

it.each([
  ["it is ended", (one: ScenePlayer) => one.end()],
  ["the tab is hidden", () => hidePage(true)],
  ["the window has another size", () => void window.dispatchEvent(new Event("resize"))]
])("is over at once when %s, and draws nothing more", (_, stop) => {
  const one = player();
  one.play();
  pass(700);
  const pictures = drawn.length;
  stop(one);
  expect(over.mock.calls).toEqual([["cut"]]);
  pass(5_000);
  expect(drawn).toHaveLength(pictures);
  // And again: nothing happens twice.
  one.end();
  hidePage(false);
  window.dispatchEvent(new Event("resize"));
  expect(over).toHaveBeenCalledTimes(1);
});

it("does not begin on a hidden tab: it is over", () => {
  hidePage(true);
  player().play();
  expect([over.mock.calls, drawn]).toEqual([[["cut"]], []]);
});

it("leaves no listener behind", () => {
  const listeners = [document, window].map((target) => {
    const on: string[] = [];
    vi.spyOn(target, "addEventListener").mockImplementation((type: string) => void on.push(type));
    vi.spyOn(target, "removeEventListener").mockImplementation((type: string) => void on.splice(on.indexOf(type), 1));
    return on;
  });
  const one = player();
  one.play();
  expect(listeners).toEqual([["visibilitychange"], ["resize"]]);
  one.end();
  expect(listeners).toEqual([[], []]);
});

it.each([0, 3])("is over when picture %i can not be drawn, and the page goes on", (nth) => {
  const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const one = player(() => {
    drawn.push(0);
    if (drawn.length > nth) throw new Error("the card is gone");
  });
  one.play();
  pass(200);
  expect(over.mock.calls).toEqual([["cut"]]);
  expect(drawn).toHaveLength(nth + 1);
  expect(said).toHaveBeenCalledTimes(1);
});
