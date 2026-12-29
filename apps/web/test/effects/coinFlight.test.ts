// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { beat, bringCoin, coinFlight, endFlights, landsIn } from "../../lib/effects/coinFlight";
import { forgetMoves, hidePage, inAir, moves, stubMoves, takenBack, wantMotion, wayOf } from "./flights";

vi.mock("../../lib/slam/picture", () => ({ loadPicture: async () => new Image() }));

/** Longer than this nothing is in the air. */
const LONGEST_MS = 900;

const place = (at: string, inside: Element = document.body): Element => {
  const element = document.createElement("div");
  element.dataset.at = at;
  inside.append(element);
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
  hidePage(false);
  forgetMoves();
  delete document.documentElement.dataset.themeMotion;
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("coins that fly", () => {
  it("are not drawn for who wants less motion, on a computer that is spared, and on a page nobody sees", () => {
    const [purse, safe] = [place("700,500"), place("80,160")];
    wantMotion(false);
    coinFlight(purse, [safe], 500);
    wantMotion(true);
    document.documentElement.dataset.themeMotion = "static";
    coinFlight(purse, [safe], 500);
    delete document.documentElement.dataset.themeMotion;
    hidePage(true);
    coinFlight(purse, [safe], 500);
    expect([inAir().length, moves.length, landsIn(safe), vi.getTimerCount()]).toEqual([0, 0, 0, 0]);
    hidePage(false);
    coinFlight(purse, [safe], 500);
    expect(inAir().length).toBeGreaterThan(3);
  });

  it("leave one place and come down into the other in an arc, moved by nothing but transform and opacity", () => {
    coinFlight(place("700,500"), [place("80,160")], 500_000);
    expect(moves).toHaveLength(inAir().length);
    for (const move of moves) {
      const way = wayOf(move);
      const [first, last] = [way[0]!, way.at(-1)!];
      expect(Math.hypot(first.x - 700, first.y - 500)).toBeLessThan(30);
      // Within the place they come to.
      expect(Math.abs(last.x - 80)).toBeLessThan(50);
      expect(Math.abs(last.y - 160)).toBeLessThan(20);
      const top = Math.min(...way.map(({ y }) => y));
      expect(top).toBeLessThan(140);
      // It falls faster and faster.
      const falls = way.slice(way.findIndex(({ y }) => y === top)).map(({ y }, nth, all) => y - (all[nth - 1]?.y ?? y));
      expect(falls.at(-1)).toBeGreaterThan(2 * falls[2]!);
      expect(new Set(move.frames.flatMap((frame) => Object.keys(frame)))).toEqual(new Set(["transform", "opacity", "offset"]));
      expect([move.frames[0]!.opacity, move.frames.at(-1)!.opacity]).toEqual([0, 0]);
    }
  });

  it("swing out to where there is room when the other place is right below, or right above, and are no pillar", () => {
    const [safe, face, rightOne] = [place("80,160"), place("50,700"), place("1300,700")];
    const swing = (from: Element, to: Element): number => {
      moves.length = 0;
      coinFlight(from, [to], 500_000);
      const [x] = from.getAttribute("data-at")!.split(",").map(Number);
      const all = moves.flatMap((move) => wayOf(move).map((at) => at.x - x!));
      return Math.max(...all) > -Math.min(...all) ? Math.max(...all) : Math.min(...all);
    };
    expect(swing(safe, face)).toBeGreaterThan(70);
    expect(swing(face, safe)).toBeGreaterThan(70);
    expect(swing(rightOne, place("1310,200"))).toBeLessThan(-70);
  });

  it("are as many as there are for a few, and never more than one can look at", () => {
    const [purse, safe] = [place("700,500"), place("80,160")];
    const many = (sum: number): number => {
      moves.length = 0;
      coinFlight(purse, [safe], sum);
      return moves.length;
    };
    expect([many(0), document.querySelector(".flights")]).toEqual([0, null]);
    expect([many(1), many(3)]).toEqual([1, 3]);
    expect(many(500)).toBeLessThan(many(5_000_000));
    expect(many(888_888_888_888)).toBeLessThanOrEqual(14);
  });

  it("come to each who gets some, all in one flight", () => {
    const rows = Array.from({ length: 10 }, (_, nth) => place(`50,${300 + nth * 31}`));
    coinFlight(place("80,160"), rows, 1_000_000);
    const landed = rows.map((row, nth) => moves.filter((move) => Math.abs(wayOf(move).at(-1)!.y - (300 + nth * 31)) < 10).length);
    expect(Math.min(...landed)).toBeGreaterThanOrEqual(2);
    expect(moves.length).toBeLessThanOrEqual(30);
    expect(document.querySelectorAll(".flights")).toHaveLength(1);
  });

  it("take ways of their own when two flights are in the air at once, and are seen to be twice as many", () => {
    const [safe, face] = [place("80,160"), place("50,700")];
    coinFlight(safe, [face], 500);
    coinFlight(safe, [face], 500);
    const ways = moves.map((move) => JSON.stringify(wayOf(move)));
    expect(new Set(ways).size).toBe(ways.length);
  });

  it("fly to nobody who is not seen, and out of nothing that is not", () => {
    const list = place("80,400");
    list.setAttribute("style", "overflow-y: auto");
    const [safe, scrolledAway, below, hidden] = [place("80,160"), place("80,500", list), place("80,900"), document.body.appendChild(document.createElement("div"))];
    for (const away of [scrolledAway, below, hidden, null]) {
      coinFlight(safe, [away], 500);
      coinFlight(away, [safe], 500);
    }
    expect(inAir()).toHaveLength(0);
    coinFlight(safe, [scrolledAway, place("80,410", list)], 500);
    expect(new Set(moves.map((move) => Math.round(wayOf(move).at(-1)!.y / 100)))).toEqual(new Set([4]));
  });

  it("are gone in time by themselves, with all that was theirs", () => {
    const safe = place("80,160");
    coinFlight(place("1300,700"), [safe], 5_000_000);
    const last = Math.max(...moves.map(({ delay, duration }) => delay + duration));
    expect(last).toBeLessThan(LONGEST_MS);
    expect(landsIn(safe)).toBeCloseTo(last, 0);
    vi.advanceTimersByTime(last - 10);
    expect(inAir().length).toBeGreaterThan(0);
    vi.advanceTimersByTime(LONGEST_MS - last + 10);
    expect([document.querySelectorAll(".flights").length, landsIn(safe), vi.getTimerCount()]).toEqual([0, 0, 0]);
  });

  it.each([
    ["the page is hidden", () => hidePage(true)],
    ["the window gets another size", () => void window.dispatchEvent(new Event("resize"))],
    ["what they fly over is closed", () => (endFlights(), endFlights())]
  ])("are gone at once when %s", (_what, happens) => {
    const [safe, purse] = [place("80,160"), place("700,500")];
    coinFlight(purse, [safe], 500);
    coinFlight(safe, [purse], 500);
    expect(document.querySelectorAll(".flights")).toHaveLength(2);
    const flying = moves.length;
    vi.advanceTimersByTime(300);
    happens();
    expect([document.querySelectorAll(".flights").length, landsIn(safe), vi.getTimerCount(), takenBack()]).toEqual([0, 0, 0, flying]);
  });
});

describe("the beat of a sum", () => {
  it("comes when the last coin has landed, and at once when none is on its way", () => {
    const [safe, sum] = [place("80,160"), place("200,160")];
    beat(sum, landsIn(safe));
    expect(moves.at(-1)).toMatchObject({ element: sum, delay: 0 });
    coinFlight(place("700,500"), [safe], 500);
    const last = Math.max(...moves.filter(({ element }) => element !== sum).map(({ delay, duration }) => delay + duration));
    vi.advanceTimersByTime(100);
    beat(sum, landsIn(safe));
    expect(moves.at(-1)).toMatchObject({ element: sum, delay: last - 100 });
  });

  it("is none for who wants less motion", () => {
    wantMotion(false);
    beat(place("200,160"), 0);
    expect(moves).toEqual([]);
  });
});
