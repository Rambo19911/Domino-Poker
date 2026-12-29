// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LIGHTS, playLight, shakeAt, type LightStage } from "../../lib/teams/growthLight";
import { SCENES, type SceneSize } from "../../lib/teams/newLevel";
import { hidePage } from "../effects/flights";
import { fakePen, stubPens, type FakePen } from "./fakePen";

/** The light in the hall as the crystal grows: with the film from its first moment on, calm when the words come, and gone without a trace. */

const SIZES = Object.keys(LIGHTS) as readonly SceneSize[];
const STAGE: LightStage = { width: 1_350, height: 750, x: 675, y: 300, unit: 460, floor: 470 };

beforeEach(() => {
  vi.useFakeTimers();
  stubPens();
});
afterEach(() => {
  hidePage(false);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function play(size: SceneSize) {
  const pens = { under: fakePen(sheet()), over: fakePen(sheet()) };
  const end = playLight(pens, STAGE, { from: 9, level: 10, size });
  return { ...pens, end };
}
const sheet = (): HTMLCanvasElement => Object.assign(document.createElement("canvas"), { width: STAGE.width, height: STAGE.height });
/** How much light is drawn on both in the next `ms`: every picture by how large and how clear it is. */
function lightIn({ under, over }: { readonly under: FakePen; readonly over: FakePen }, ms: number): number {
  for (const { drawn } of [under, over]) drawn.length = 0;
  vi.advanceTimersByTime(ms);
  return [under, over].flatMap(({ drawn }) => drawn).reduce((sum, { width, height, alpha }) => sum + width * height * alpha, 0);
}

it.each(SIZES)("strikes its last blow before the words come, and is over soon after the film: %s", (size) => {
  const { blows, answers, lasts } = LIGHTS[size];
  const { film, words } = SCENES[size];
  expect(Math.max(...blows.map(({ at }) => at), answers ?? 0) * 1_000).toBeLessThan(words - 300);
  expect(lasts * 1_000 - film).toBeGreaterThan(0);
  expect(lasts * 1_000 - film).toBeLessThan(1_000);
});

it("is the more the greater the level", () => {
  const most = SIZES.map((size) => {
    const scene = play(size);
    const all = lightIn(scene, LIGHTS[size].lasts * 1_000 - 50);
    scene.end();
    return all;
  });
  expect(most[1]! > most[0]! && most[2]! > 2 * most[1]!, String(most)).toBe(true);
});

it.each(SIZES)("is brightest with its blows, and leaves empty pictures behind when it is over: %s", (size) => {
  const scene = play(size);
  const last = LIGHTS[size].blows.at(-1)!.at * 1_000;
  lightIn(scene, last - 60);
  const [before, after] = [lightIn(scene, 50), lightIn(scene, 60)];
  expect(after).toBeGreaterThan(before);
  vi.advanceTimersByTime(LIGHTS[size].lasts * 1_000);
  expect([scene.under.canvas.width, scene.over.canvas.height, lightIn(scene, 500)]).toEqual([0, 0, 0]);
  expect(vi.getTimerCount()).toBe(0);
});

it.each([
  ["whoever closes the hall", ({ end }: ReturnType<typeof play>) => (end(), end())],
  ["a page that is not seen any more", () => hidePage(true)]
])("ends at once with %s", (_who, leave) => {
  const scene = play("great");
  lightIn(scene, 1_000);
  leave(scene);
  expect([scene.under.canvas.width, lightIn(scene, 500), vi.getTimerCount()]).toEqual([0, 0, 0]);
});

describe("the hall", () => {
  const strongest = (size: SceneSize, from: number, to: number): number => {
    let most = 0;
    for (let time = from; time < to; time += 0.004) most = Math.max(most, Math.hypot(...shakeAt(time, size)));
    return most;
  };

  it("trembles only under the hard blows, by little, and stands still again", () => {
    expect([strongest("small", 0, 4), strongest("great", 0, 0.84)]).toEqual([0, 0]);
    expect(strongest("great", 0.85, 1)).toBeGreaterThan(0.008);
    expect(strongest("great", 0, 6)).toBeLessThan(0.02);
    expect(strongest("great", 3.2, 6)).toBeLessThan(0.0005);
  });
});
