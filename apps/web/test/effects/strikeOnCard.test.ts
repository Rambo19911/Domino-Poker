// @vitest-environment happy-dom
import { parseCrest, type Picture } from "@domino-poker/shared";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { Strike } from "../../lib/effects/strike";
import { MOMENTS } from "../../lib/effects/strike/moments";
import type { Measured } from "../../lib/effects/strike/stage";
import { loadPicture } from "../../lib/slam/picture";

/**
 * The scene on a graphics card that only writes down what it is told: that every layer is told all it asks for, at every
 * moment, that it is as large as the page and no larger than is of use, and that all it took is given back.
 */

const SIDE = 32;
const grey: Picture = { width: SIDE, height: SIDE, data: new Uint8ClampedArray(SIDE * SIDE * 4).fill(200) };
vi.mock("../../lib/slam/picture", () => ({ loadPicture: vi.fn() }));
vi.mock("../../lib/teams/crestDrawing", () => ({
  crestLayers: async () => ({ shield: { light: grey, gloss: grey }, pattern: { light: grey, gloss: grey }, figure: grey, frame: grey, laurel: null }),
  drawnCrest: async (_design: unknown, _how: unknown, isOver: () => boolean) => (isOver() ? null : ({ width: SIDE, height: SIDE }))
}));

const design = parseCrest("1-11-1-1-12-1-v1")!;
const PAGE: Measured = { width: 1_342, height: 744, art: { x: 400, y: 80, side: 511 }, from: { x: 13, y: 78, side: 552 }, hall: { x: -100, y: -50, width: 1_513, height: 851 }, hasWalls: true, purse: { x: 1_170, y: 700 } };

const card = { is: "fast" as "fast" | "slow" | "none", lost: 0, drawn: 0, erased: 0, fields: [] as string[] };
/** Every uniform that a program's text names is asked for, so a layer that is not told one of them throws. */
function pen() {
  const texts = new WeakMap<object, string>();
  const GL = { FLOAT: 1, FLOAT_VEC2: 2, FLOAT_VEC3: 3, FLOAT_VEC4: 4, SAMPLER_2D: 5, LINK_STATUS: 6, ACTIVE_UNIFORMS: 7, ZERO: 0, ONE: 1 } as const;
  const kinds: Readonly<Record<string, number>> = { float: GL.FLOAT, vec2: GL.FLOAT_VEC2, vec3: GL.FLOAT_VEC3, vec4: GL.FLOAT_VEC4, sampler2D: GL.SAMPLER_2D };
  const uniformsOf = (program: object) => {
    const found = [...texts.get(program)!.matchAll(/uniform (\w+) ([^;]+);/gu)].flatMap(([, kind, names]) => names!.split(",").map((name) => ({ name: name.trim().replace(/\[\d\]/u, "[0]"), type: kinds[kind!]! })));
    return [...new Map(found.map((one) => [one.name, one])).values()];
  };
  const own = {
    ...GL,
    createShader: () => ({}),
    createProgram: () => ({}),
    createTexture: () => ({}),
    createBuffer: () => ({}),
    createVertexArray: () => ({}),
    createFramebuffer: () => ({}),
    shaderSource: (shader: object, text: string) => void texts.set(shader, text),
    attachShader: (program: object, shader: object) => void texts.set(program, (texts.get(program) ?? "") + texts.get(shader)),
    getProgramParameter: (program: object, what: number) => (what === GL.LINK_STATUS ? true : uniformsOf(program).length),
    getActiveUniform: (program: object, nth: number) => uniformsOf(program)[nth],
    getUniformLocation: () => ({}),
    getExtension: (name: string) => (name === "WEBGL_lose_context" ? { loseContext: () => void (card.lost += 1) } : {}),
    // Empty pictures, which it draws itself.
    texImage2D: (...how: unknown[]) => void (how.at(-1) === null && card.fields.push(`${how[3]}x${how[4]}`)),
    drawArrays: () => void (card.drawn += 1),
    drawArraysInstanced: () => void (card.drawn += 1),
    blendFunc: (from: number) => void (card.erased += from === GL.ZERO ? 1 : 0)
  };
  return new Proxy(own, { get: (target, name) => (name in target ? target[name as keyof typeof target] : /^[A-Z_0-9]+$/u.test(String(name)) ? String(name) : () => undefined) });
}

const ready = async (page = PAGE, isOver = () => false): Promise<Strike | null> => {
  const strike = Strike.of(design, "/hall.avif", page, isOver);
  await vi.runAllTimersAsync();
  return strike;
};
const frames: number[] = [];
const onEnd = vi.fn();
const play = (strike: Strike, page = PAGE): (() => void) => strike.play(page, { onFrame: (time) => void frames.push(time), onEnd });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance", "requestAnimationFrame", "cancelAnimationFrame"] });
  Object.assign(card, { is: "fast", lost: 0, drawn: 0, erased: 0, fields: [] });
  frames.length = 0;
  onEnd.mockReset();
  vi.mocked(loadPicture).mockReset().mockResolvedValue({} as HTMLImageElement);
  vi.stubGlobal("devicePixelRatio", 1);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(((kind: string, how?: WebGLContextAttributes) => {
    if (kind === "2d") return { drawImage: () => undefined };
    return card.is === "none" || (card.is === "slow" && how?.failIfMajorPerformanceCaveat) ? null : pen();
  }) as never);
});
afterEach(() => {
  expect(vi.getTimerCount(), "nothing goes on").toBe(0);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("draws the whole scene, on a canvas as large as the page, and leaves the page to be seen at its end", async () => {
  const strike = (await ready())!;
  expect([strike.canvas.width, strike.canvas.height]).toEqual([PAGE.width, PAGE.height]);
  play(strike);
  await vi.advanceTimersByTimeAsync(3_000);
  expect(strike.canvas.style.opacity).toBe("1");
  await vi.advanceTimersByTimeAsync(1_100);
  expect(onEnd.mock.calls).toEqual([["whole"]]);
  expect(frames[0]).toBe(0);
  expect(frames.at(-1)!).toBeGreaterThan(MOMENTS.end - 0.05);
  expect(Number(strike.canvas.style.opacity)).toBeLessThan(0.01);
  // The page's own crest is let through to the eye.
  expect(card.erased).toBeGreaterThan(0);
  strike.close();
});

it("has drawn every layer once before it is played, so that nothing jams then", async () => {
  const strike = (await ready())!;
  const rehearsed = card.drawn;
  expect(rehearsed).toBeGreaterThan(20);
  expect([frames, onEnd.mock.calls]).toEqual([[], []]);
  strike.close();
});

it("gives back all it took, also in the middle of it, and then does nothing more", async () => {
  const strike = (await ready())!;
  play(strike);
  await vi.advanceTimersByTimeAsync(1_000);
  strike.close();
  expect(onEnd.mock.calls).toEqual([["cut"]]);
  expect([card.lost, strike.canvas.width, strike.canvas.height]).toEqual([1, 0, 0]);
  const { drawn } = card;
  await vi.advanceTimersByTimeAsync(5_000);
  expect(card.drawn).toBe(drawn);
});

it("is over when the card is taken away", async () => {
  const strike = (await ready())!;
  play(strike);
  await vi.advanceTimersByTimeAsync(1_000);
  strike.canvas.dispatchEvent(new Event("webglcontextlost"));
  expect(onEnd.mock.calls).toEqual([["cut"]]);
  strike.close();
  expect(onEnd).toHaveBeenCalledTimes(1);
});

it.each([["without WebGL2", "none"], ["where the processor would have to draw it", "slow"]] as const)("is not there %s, and nothing is loaded for it then", async (_, is) => {
  card.is = is;
  expect(await ready()).toBeNull();
  expect(loadPicture).not.toHaveBeenCalled();
});

it("gives all back when a picture does not come, and when nobody waits for it any more", async () => {
  vi.mocked(loadPicture).mockRejectedValue(new Error("no such picture"));
  await expect(Strike.of(design, "/hall.avif", PAGE, () => false)).rejects.toThrow("no such picture");
  expect(card.lost).toBe(1);
  await vi.runAllTimersAsync();
  vi.mocked(loadPicture).mockReset().mockResolvedValue({} as HTMLImageElement);
  expect(await ready(PAGE, () => true)).toBeNull();
  let asked = 0;
  expect(await ready(PAGE, () => (asked += 1) > 12), "in the middle of the rehearsal").toBeNull();
  expect(card.lost).toBe(3);
});

it.each([
  [{ width: 1_366, height: 768 }, 1, [1_366, 768]],
  [{ width: 1_366, height: 768 }, 1.25, [1_708, 960]],
  // More of it nobody sees.
  [{ width: 1_366, height: 768 }, 2, [2_049, 1_152]],
  // On a very large screen it is drawn smaller, in the same shape.
  [{ width: 3_840, height: 2_160 }, 1, [2_560, 1_440]],
  [{ width: 1_920, height: 1_080 }, 2, [2_560, 1_440]]
])("on a page of %o with %f points to a pixel it is drawn in %o", async (size, ratio, drawn) => {
  vi.stubGlobal("devicePixelRatio", ratio);
  const strike = (await ready({ ...PAGE, ...size }))!;
  expect([strike.canvas.width, strike.canvas.height]).toEqual(drawn);
  strike.close();
});

it("fits the page as it is when it is played, and not as it was when it was made ready", async () => {
  const strike = (await ready())!;
  play(strike, { ...PAGE, width: 1_000, height: 600 });
  expect([strike.canvas.width, strike.canvas.height]).toEqual([1_000, 600]);
  // What is soft is drawn at half the size.
  expect(card.fields).toEqual(["671x372", "500x300"]);
  strike.close();
});
