// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { Motions } from "../../lib/crystal/motions";

/** Parts of one moment that are made one after another, and go by one clock. */

const clock = { currentTime: 0 as number | null };
/** As a page gives them: a motion has no time of its own until the first picture is drawn. */
class Motion {
  startTime: number | null = null;
}

beforeEach(() => {
  vi.useFakeTimers();
  clock.currentTime = 500;
  Object.defineProperty(document, "timeline", { configurable: true, value: clock });
  Element.prototype.animate = () => new Motion() as unknown as Animation;
});

afterEach(() => {
  Reflect.deleteProperty(document, "timeline");
  Reflect.deleteProperty(Element.prototype, "animate");
  vi.useRealTimers();
});

const shift = [{ opacity: 0 }, { opacity: 1 }];

it("counts what is made later from the beginning of the first motion, and tells how long that is ago", () => {
  const motions = new Motions();
  const part = document.createElement("i");
  const first = motions.plays(part, shift, 0, 100)!;
  expect([motions.plays(part, shift, 0, 100)!.startTime, motions.now]).toEqual([null, 0]);
  first.startTime = 520;
  clock.currentTime = 1_720;
  expect(motions.now).toBe(1_200);
  expect([motions.plays(part, shift, 0, 100)!.startTime, motions.timed(part, [{ at: 0, opacity: 0 }, { at: 9, opacity: 1 }])!.startTime]).toEqual([520, 520]);
  expect(motions.lives(part, shift, 100)!.startTime).toBeNull();
});

it("makes nothing more once it is stopped", () => {
  const motions = new Motions();
  const made: number[] = [];
  motions.later(100, () => made.push(100));
  motions.later(300, () => made.push(300));
  vi.advanceTimersByTime(200);
  motions.stop();
  vi.advanceTimersByTime(1_000);
  expect(made).toEqual([100]);
});
