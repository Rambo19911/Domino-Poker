import { afterEach, describe, expect, it, vi } from "vitest";

import { Mycelium, pathOf, pointAt, rounded, type MyceliumThread } from "../../lib/effects/mycelium";

afterEach(() => vi.unstubAllGlobals());

const WAY = [
  { x: 0, y: 50 },
  { x: 100, y: 50 }
];
const thread = (alive: number, id = "a"): MyceliumThread => ({ id, points: WAY, to: `end of ${id}`, alive, order: 0, tone: "plain" });

/** A canvas that remembers how far to the right a line in colour was drawn. */
function canvas() {
  const drawn = { reach: 0, clears: 0 };
  let line = 0;
  const pen = {
    canvas: {},
    strokeStyle: "",
    setTransform: () => undefined,
    clearRect: () => {
      drawn.clears += 1;
      drawn.reach = 0;
    },
    beginPath: () => (line = 0),
    moveTo: () => undefined,
    lineTo: (x: number) => (line = Math.max(line, x)),
    stroke() {
      if (this.strokeStyle.includes("1 2 3")) drawn.reach = Math.max(drawn.reach, line);
    },
    arc: () => undefined,
    fill: () => undefined
  };
  return { drawn, element: { getContext: () => pen } as unknown as HTMLCanvasElement };
}

/** The page's frames, played by the test. */
function frames() {
  let next: ((now: number) => void) | null = null;
  let now = 0;
  vi.stubGlobal("requestAnimationFrame", (run: (now: number) => void) => ((next = run), 1));
  vi.stubGlobal("cancelAnimationFrame", () => (next = null));
  vi.spyOn(performance, "now").mockReturnValue(0);
  return {
    waiting: () => next !== null,
    play: (seconds: number) => {
      for (let step = 0; step < seconds * 60 && next !== null; step += 1) {
        const run: (now: number) => void = next;
        next = null;
        now += 1_000 / 60;
        run(now);
      }
    }
  };
}

function grown(moving: boolean) {
  const under = canvas();
  const fed = vi.fn();
  const mycelium = Mycelium.on(under.element, canvas().element, moving, fed)!;
  mycelium.look(200, 100, 1, { line: "9 9 9", glow: "1 2 3", own: "1 2 3" });
  return { mycelium, drawn: under.drawn, fed };
}

describe("a thread's line", () => {
  it("keeps its ends when its corners are rounded, and is measured along the way", () => {
    const line = rounded([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }]);
    expect([line[0], line.at(-1)]).toEqual([{ x: 0, y: 0 }, { x: 10, y: 10 }]);
    expect(line).not.toContainEqual({ x: 10, y: 0 });
    const path = pathOf([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }]);
    expect(path.total).toBe(20);
    expect(pointAt(path, 15)).toEqual({ x: 10, y: 5 });
    expect(pointAt(path, 99)).toEqual({ x: 10, y: 10 });
  });
});

describe("the mycelium", () => {
  it("grows a thread to its end and feeds what it leads to", () => {
    const page = frames();
    const { mycelium, drawn, fed } = grown(true);
    mycelium.show([thread(1)], []);
    page.play(0.55);
    expect(drawn.reach).toBeGreaterThan(0);
    expect(drawn.reach).toBeLessThan(100);
    page.play(3);
    expect(drawn.reach).toBeCloseTo(100, 0);
    expect(fed).toHaveBeenCalledWith("end of a");
  });

  it("stops a thread that waits part of the way, and goes on when it may", () => {
    const page = frames();
    const { mycelium, drawn } = grown(true);
    mycelium.show([thread(0.4)], []);
    page.play(3);
    expect(drawn.reach).toBeCloseTo(40, 0);
    mycelium.show([thread(1)], []);
    page.play(3);
    expect(drawn.reach).toBeCloseTo(100, 0);
  });

  it("without motion draws the threads as they will stand, and asks for no frame", () => {
    const page = frames();
    const { mycelium, drawn } = grown(false);
    mycelium.show([thread(1)], []);
    expect(drawn.reach).toBeCloseTo(100, 0);
    expect(page.waiting()).toBe(false);
  });

  it("asks for no more frames where only the plan is drawn, or once it is put away", () => {
    const page = frames();
    const { mycelium } = grown(true);
    mycelium.show([thread(0)], []);
    page.play(1);
    expect(page.waiting()).toBe(false);
    mycelium.show([thread(1)], []);
    expect(page.waiting()).toBe(true);
    mycelium.stop();
    expect(page.waiting()).toBe(false);
  });
});
