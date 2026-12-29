// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { endFlights } from "../../lib/effects/coinFlight";
import { crownFlight, type CrownPlaces } from "../../lib/effects/crownFlight";
import { forgetMoves, hidePage, inAir, moves, movesInAir, stubMoves, takenBack, wantMotion, wayOf } from "./flights";

/** Ann led, and stands two rows over Cid, who leads now; her name is longer. */
function list(): CrownPlaces {
  document.body.innerHTML = '<ul><li><span data-at="180,300"></span></li><li><span data-at="120,362"></span><img data-at="180,362"></li></ul>';
  const [oldName, newName] = document.querySelectorAll("span");
  return { oldName: oldName!, newName: newName!, crown: document.querySelector("img") };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  Object.assign(window, { innerWidth: 1366, innerHeight: 768 });
  stubMoves();
  wantMotion(true);
});
afterEach(() => {
  endFlights();
  hidePage(false);
  forgetMoves();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the crown that flies", () => {
  it("leaves the place it had beside the old name and comes to the one it has now, which is empty so long", () => {
    const places = list();
    crownFlight(places);
    const way = wayOf(movesInAir()[0]!);
    // As far from the end of the old name as it is from that of the new one.
    expect(way[0]).toEqual({ x: 240, y: 300 });
    expect(way.at(-1)).toEqual({ x: 180, y: 362 });
    // It goes beside the names, and not over them.
    expect(Math.max(...way.map(({ x }) => x))).toBeGreaterThan(245);
    const stands = moves.find(({ element }) => element === places.crown)!;
    expect([stands.frames.at(-1)!.opacity, stands.duration]).toEqual([0, movesInAir()[0]!.duration]);
    expect(stands.duration).toBeLessThan(900);
    vi.advanceTimersByTime(900);
    expect([inAir().length, takenBack(), vi.getTimerCount()]).toEqual([0, 2, 0]);
  });

  it("stands at the old name until it is time", () => {
    const places = list();
    crownFlight(places, 800);
    const stands = moves.find(({ element }) => element === places.crown)!;
    const at = 800 / stands.duration;
    expect(stands.frames.map(({ transform, opacity, offset }) => [transform, opacity, offset])).toEqual([0, at, at, 1].map((offset, nth) => ["translate(60px, -62px)", nth < 2 ? 1 : 0, offset]));
    expect(movesInAir()[0]!.delay).toBe(800);
    vi.advanceTimersByTime(1_500);
    expect(inAir()).toHaveLength(1);
    vi.advanceTimersByTime(200);
    expect(inAir()).toHaveLength(0);
  });

  it("is simply where it is now for who wants less motion, on a page nobody sees, and when one of the two is not on the screen", () => {
    const places = list();
    wantMotion(false);
    crownFlight(places);
    wantMotion(true);
    hidePage(true);
    crownFlight(places);
    hidePage(false);
    for (const gone of ["oldName", "newName", "crown"] as const) crownFlight({ ...places, [gone]: null });
    expect([moves.length, inAir().length]).toEqual([0, 0]);
  });
});
