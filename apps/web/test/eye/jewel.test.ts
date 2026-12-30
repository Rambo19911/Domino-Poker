// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { eyeJewel, type Jewel, type JewelState } from "../../lib/eye/jewel";
import { wantMotion } from "../slam/table";
import { letMove, moveNothing, moving } from "../teams/moving";

/** The button of the Eye as a jewel: what moves in each of its states, and how it comes to the next. */

let jewel: Jewel;
const part = (name: string) => jewel.node.querySelector<HTMLElement>(`.${name}`)!;
const names = (endless: boolean) => [...new Set(moving().filter((one) => one.endless === endless).map(({ element }) => element.className))].sort();
const hasWave = () => names(false).includes("eyeWave");
/** It has come to this state, and what moved on the way there is forgotten. */
function isIn(state: JewelState): void {
  jewel.go(state);
  vi.advanceTimersByTime(1_000);
  letMove();
}

/** As a browser gives it: a matrix, whatever was written. */
const asDrawn = (element: Element) => ({ transform: `matrix(1, 0, 0, ${/scaleY\(([\d.]+)\)/u.exec((element as HTMLElement).style.transform)?.[1] ?? 1}, 0, 0)` }) as CSSStyleDeclaration;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("getComputedStyle", asDrawn);
  wantMotion(true);
  letMove();
  jewel = eyeJewel();
  document.body.append(jewel.node);
});
afterEach(() => {
  jewel.end();
  jewel.node.remove();
  moveNothing();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("opens as the turn comes, with a wave of light, and looks about until it is pressed", () => {
  jewel.go("may");
  expect([jewel.node.dataset.state, hasWave(), names(true)]).toEqual(["may", true, []]);
  vi.advanceTimersByTime(500);
  expect(names(true)).toContain("eyeLook");
  const blinks = moving().filter(({ endless, element }) => endless && element.className !== "eyeLook");
  expect(blinks.length).toBeGreaterThan(0);

  jewel.go("armed");
  expect([hasWave(), names(true)]).toEqual([true, []]);
  vi.advanceTimersByTime(5_000);
  expect(names(true)).toEqual([]);
});

it("does not open anew when it is put away: it is open", () => {
  isIn("armed");
  jewel.go("may");
  expect(moving()).toEqual([]);
  vi.advanceTimersByTime(100);
  expect(names(true)).toContain("eyeLook");
});

it("shuts as it is used, with no wave, and is shut when the page finds it so", () => {
  isIn("armed");
  jewel.go("spent");
  expect([moving().length > 0, hasWave(), names(true)]).toEqual([true, false, []]);
  jewel.end();
  letMove();
  jewel = eyeJewel();
  jewel.go("spent");
  vi.advanceTimersByTime(5_000);
  expect([jewel.node.dataset.state, moving()]).toEqual(["spent", []]);
});

it("looks at what is pointed at only while a back is to be chosen, and no farther than an eye can", () => {
  const look = () => part("eyeLook").style.transform;
  isIn("may");
  jewel.lookAt([80, 0]);
  expect(look()).toBe("");
  isIn("armed");
  const ways = [[80, 0], [0, -80], [160, 0], [1_600, 0], [-1_600, 0], [0, 0]] as const;
  expect(ways.map((way) => (jewel.lookAt(way), look()))).toEqual([
    "translate(4.00px, 0.00px) scaleX(0.940)",
    "translate(0.00px, -2.00px) scaleX(1.000)",
    "translate(8.00px, 0.00px) scaleX(0.880)",
    "translate(8.00px, 0.00px) scaleX(0.880)",
    "translate(-8.00px, 0.00px) scaleX(0.880)",
    "translate(0.00px, 0.00px) scaleX(1.000)"
  ]);
  isIn("may");
  expect(look()).toBe("");
});

it("goes from state to state without a motion where none is wanted", () => {
  wantMotion(false);
  for (const state of ["may", "armed", "spent", "wait"] as const) {
    jewel.go(state);
    vi.advanceTimersByTime(1_000);
    expect([jewel.node.dataset.state, moving()]).toEqual([state, []]);
  }
});

it("leaves nothing running", () => {
  jewel.go("may");
  jewel.end();
  expect([moving().filter(({ element }) => element.className !== "eyeWave"), vi.getTimerCount()]).toEqual([[], 0]);
  isIn("may");
  jewel.end();
  expect(vi.getTimerCount()).toBe(0);
});
