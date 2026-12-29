// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { bringCoin, coinFlight, endFlights, firstLandsIn, glide, landsIn } from "../../lib/effects/coinFlight";
import { forgetMoves, moves, stubMoves, wantMotion } from "../effects/flights";

/** What of a team's screen waits for the coins that are on their way: a bar, a row, a number. */

vi.mock("../../lib/slam/picture", () => ({ loadPicture: async () => new Image() }));

const place = (at: string): Element => {
  const element = document.createElement("div");
  element.dataset.at = at;
  document.body.append(element);
  return element;
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  document.body.innerHTML = "";
  Object.assign(window, { innerWidth: 1366, innerHeight: 768 });
  stubMoves();
  wantMotion(true);
  bringCoin();
  await Promise.resolve();
});
afterEach(() => {
  endFlights();
  forgetMoves();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("what waits for the coins", () => {
  it("hears when the first of them is there, and when the last", () => {
    const [safe, purse] = [place("80,160"), place("700,500")];
    expect(firstLandsIn(safe)).toBe(0);
    coinFlight(purse, [safe], 5_000_000);
    const all = moves.map(({ delay, duration }) => delay + duration);
    expect([firstLandsIn(safe), landsIn(safe), firstLandsIn(purse), firstLandsIn(null)]).toEqual([expect.closeTo(Math.min(...all), 0), expect.closeTo(Math.max(...all), 0), 0, 0]);
    vi.advanceTimersByTime(Math.min(...all) + 20);
    expect(firstLandsIn(safe), "it is there already").toBe(0);
    expect(landsIn(safe)).toBeGreaterThan(0);
  });

  it("stays as it was until then, and glides to how it is; for who wants less motion it is so at once", () => {
    const bar = place("660,600");
    const frames = [{ transform: "scaleX(0.2)" }, { transform: "scaleX(0.5)" }];
    glide(bar, frames, 480);
    expect(moves).toEqual([{ element: bar, frames, delay: 480, duration: expect.any(Number) }]);
    expect(480 + moves[0]!.duration, "all of it is one moment").toBeLessThanOrEqual(900);
    wantMotion(false);
    glide(bar, frames, 0);
    glide(null, frames, 0);
    expect(moves).toHaveLength(1);
  });
});
