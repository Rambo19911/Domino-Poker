// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SlamMoment } from "../../lib/slam/moment";
import { SlamPlayer, type SlamPlay } from "../../lib/slam/player";
import { screenShake, tableEffects } from "../../lib/tableEffects";
import { holdClock, moved, setTable, styles, stubPen, stubPlaces, tile, wantMotion } from "./table";

const ACE: SlamMoment = { power: 0.4, shake: "none", reach: "trick" };
const TRUMP: SlamMoment = { power: 0.75, shake: "light", reach: "trickAndHand" };
const DECIDER: SlamMoment = { power: 1.25, shake: "strong", reach: "table" };
const STRIKE_AT = 495;

let pen: ReturnType<typeof stubPen>;

/** A table with `trick` tiles on it, and a player of its effects. */
function open(options: Parameters<typeof setTable>[0] = {}) {
  setTable(options);
  const [canvas, flash] = [document.createElement("canvas"), document.createElement("div")];
  document.body.append(flash, canvas);
  const cues: string[] = [];
  const player = new SlamPlayer(document.getElementById("room")!, { canvas, pen: pen.pen, flash }, ({ cue }) => cues.push(cue));
  const play = (more: Partial<SlamPlay> = {}) => player.play({ effect: "slam.gold-sparks", moment: TRUMP, nth: options.trick ?? 1, from: { x: 600, y: 900 }, ...more });
  return { player, play, canvas, flash, cues };
}

/** Every picture of the next `ms`, with what `look` sees on it. */
function watch<T>(ms: number, look: () => T): T[] {
  const seen: T[] = [];
  for (let passed = 0; passed < ms; passed += 16) {
    vi.advanceTimersByTime(16);
    seen.push(look());
  }
  return seen;
}

beforeEach(() => {
  holdClock();
  wantMotion(true);
  stubPlaces();
  pen = stubPen();
});

afterEach(() => {
  tableEffects.set(true);
  screenShake.set(true);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("a slammed tile", () => {
  it("is where it came from at once, strikes in its place after its flight, and leaves nothing behind", () => {
    const { play, canvas, flash, cues } = open({ trick: 3 });
    const before = styles();
    play();
    // The tile left the hand 400 px under its first place in the trick, 184 px from the third.
    expect(moved("trick 3")).toBeCloseTo(Math.hypot(184, 400), 0);
    vi.advanceTimersByTime(STRIKE_AT - 5);
    expect(cues).toEqual([]);
    vi.advanceTimersByTime(5);
    expect(cues).toEqual(["landed"]);
    expect(moved("trick 3")).toBeLessThan(1);
    vi.advanceTimersByTime(4000);
    expect(styles()).toEqual(before);
    expect([canvas.dataset.on, flash.dataset.on, flash.getAttribute("style")]).toEqual([undefined, undefined, null]);
  });

  it("draws nothing and asks for no picture once it is over, nor before anything is played", () => {
    const { play } = open();
    expect(vi.getTimerCount()).toBe(0);
    play();
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    vi.advanceTimersByTime(4000);
    expect(vi.getTimerCount()).toBe(0);
    pen.reset();
    vi.advanceTimersByTime(4000);
    expect(pen.drawn()).toBe(0);
  });

  it("waits for its tile while the table still shows the trick before", () => {
    const { play, cues } = open({ trick: 4 });
    const before = styles();
    play({ nth: 1 });
    vi.advanceTimersByTime(100);
    expect(styles()).toEqual(before);
    setTable({ trick: 1 });
    vi.advanceTimersByTime(116);
    expect(moved("trick 1")).toBeGreaterThan(0);
    vi.advanceTimersByTime(STRIKE_AT);
    expect(cues).toEqual(["landed"]);
  });

  it("is ended by the next one at once, with every tile back in its place", () => {
    const { play, cues } = open({ trick: 2 });
    const before = styles();
    play({ moment: DECIDER });
    vi.advanceTimersByTime(STRIKE_AT + 200);
    expect(styles()).not.toEqual(before);
    // The table does not show the next tile yet, so nothing of its own is drawn.
    play({ nth: 3 });
    expect(styles()).toEqual(before);
    expect(cues).toEqual(["landed"]);
  });

  it("strikes once for two tiles 50 ms apart", () => {
    const { play, cues, flash } = open({ trick: 1 });
    play();
    vi.advanceTimersByTime(50);
    document.querySelector("section")!.insertAdjacentHTML("beforeend", '<div class="playedTileWithLabel"><span class="dominoTile" data-at="692,500" data-tile="trick 2"></span></div>');
    play({ nth: 2 });
    expect(cues).toEqual(["landed"]);
    expect(tile("trick 1").getAttribute("style")).toBeNull();
    const lit = watch(4000, () => Number(flash.style.opacity || 0) > 0);
    expect(lit.filter((now, nth) => now && !lit[nth - 1])).toHaveLength(1);
    expect(cues).toEqual(["landed", "landed"]);
  });

  it("strikes on time where no pictures are drawn", () => {
    const { player, play, cues } = open();
    vi.stubGlobal("requestAnimationFrame", () => 1);
    play();
    player.send({ type: "trickEnd" });
    vi.advanceTimersByTime(STRIKE_AT + 1);
    expect(cues).toEqual(["landed", "trickEnd"]);
  });
});

describe("how much a slam moves", () => {
  /** The farthest each tile gets from its place. */
  function farthest(moment: SlamMoment) {
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const { play } = open({ trick: 2 });
    play({ moment });
    vi.advanceTimersByTime(STRIKE_AT);
    const seen = watch(1500, () => ["trick 1", "hand 2", "other"].map(moved));
    const [trick, hand, other] = [0, 1, 2].map((nth) => Math.max(...seen.map((now) => now[nth]!)));
    return { trick: trick!, hand: hand!, other: other! };
  }

  it("is the trick alone for an ace", () => {
    const { trick, hand, other } = farthest(ACE);
    expect(trick).toBeGreaterThan(2);
    expect([hand, other]).toEqual([0, 0]);
  });

  it("is a little of the player's hand too for a trump, and not the tiles of the others", () => {
    const { trick, hand, other } = farthest(TRUMP);
    expect(trick).toBeGreaterThan(hand);
    expect(hand).toBeGreaterThan(1);
    expect(other).toBe(0);
  });

  it("is every tile when a bid is decided", () => {
    const { trick, hand, other } = farthest(DECIDER);
    for (const each of [trick, hand, other]) expect(each).toBeGreaterThan(2);
  });

  it("shakes the table for a trump, and not for an ace", () => {
    const stage = () => document.querySelector<HTMLElement>(".fixedStage")!.style.getPropertyValue("translate");
    const { play } = open({ trick: 1 });
    play({ moment: ACE });
    expect(watch(2000, stage).filter((style) => style !== "")).toEqual([]);
    play({ moment: TRUMP });
    expect(watch(2000, stage).filter((style) => style !== "").length).toBeGreaterThan(10);
  });
});

describe("what a slam throws", () => {
  /** How many particles there are as it strikes. */
  function thrown(options: Parameters<typeof setTable>[0], more: Partial<SlamPlay> = {}): number {
    const { play, player } = open(options);
    play(more);
    vi.advanceTimersByTime(more.effect === null ? 0 : STRIKE_AT);
    const count = pen.drawn();
    player.stop();
    pen.reset();
    return count;
  }

  it("is half as much on a phone", () => {
    // The dust and the sparks: the embers only begin to glow.
    expect(thrown({})).toBe(26 + 230);
    expect(thrown({ phone: true })).toBe((26 + 230) / 2);
  });

  it("is a little dust for a tile without a slam", () => {
    expect(thrown({}, { effect: null })).toBe(14);
    expect(thrown({ phone: true }, { effect: null })).toBe(7);
  });
});

describe("a tile that only knocks", () => {
  it.each([["its player wears no effect", { effect: null }], ["it is a plain one", { moment: null }], ["its effect is not known here", { effect: "slam.not-yet" }]])("because %s: it dips for 120 ms, and nothing shakes", (_, more) => {
    const { play, cues, flash } = open({ trick: 2 });
    const before = styles();
    play(more);
    expect(cues).toEqual(["landed"]);
    vi.advanceTimersByTime(64);
    expect(Number(tile("trick 2").style.getPropertyValue("scale"))).toBeCloseTo(0.96, 2);
    expect(["trick 1", "hand 1", "other"].map(moved)).toEqual([0, 0, 0]);
    expect(flash.style.opacity || "0").toBe("0");
    vi.advanceTimersByTime(500);
    expect(styles()).toEqual(before);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("for who wants less motion", () => {
  beforeEach(() => wantMotion(false));

  it("a slam is a short light: nothing flies, shakes or is thrown", () => {
    const { play, cues, flash } = open({ trick: 2 });
    const before = styles();
    play({ moment: DECIDER });
    expect(cues).toEqual(["landed"]);
    expect(Number(flash.style.opacity)).toBeGreaterThan(0);
    const seen = watch(1600, () => [["trick 1", "trick 2", "hand 1", "other"].some((name) => tile(name).style.getPropertyValue("translate") !== ""), tile("trick 2").style.filter !== ""]);
    expect(seen.some(([moves]) => moves)).toBe(false);
    expect(seen.some(([, shines]) => shines)).toBe(true);
    expect(pen.drawn()).toBe(0);
    expect(styles()).toEqual(before);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("no more than three flashes start in a second, and none is brighter than 0.42", () => {
    const { play, flash } = open();
    const lit = Array.from({ length: 6 }, () => {
      play();
      const opacity = Number(flash.style.opacity || 0);
      vi.advanceTimersByTime(100);
      return opacity;
    });
    expect(lit.map((opacity) => opacity > 0)).toEqual([true, true, true, false, false, false]);
    expect(Math.max(...lit)).toBeLessThanOrEqual(0.42);
  });

  it("a plain tile does nothing at all", () => {
    const { play, cues } = open();
    play({ moment: null });
    expect(cues).toEqual(["landed"]);
    expect(pen.drawn()).toBe(0);
  });
});

describe("for who has turned the effects off", () => {
  beforeEach(() => tableEffects.set(false));

  it.each([["a slam", DECIDER], ["a plain tile", null]])("%s is only laid down: it is heard at once, and nothing moves or is drawn", (_, moment) => {
    const { play, cues, canvas } = open({ trick: 2 });
    const before = styles();
    play({ moment });
    expect(cues).toEqual(["landed"]);
    expect([styles(), canvas.dataset.on, pen.drawn(), vi.getTimerCount()]).toEqual([before, undefined, 0, 0]);
  });

  it("a tile is heard at once also while the table still shows the trick before", () => {
    const { play, cues } = open({ trick: 4 });
    play({ nth: 1 });
    expect(cues).toEqual(["landed"]);
  });
});

it("for who has turned the shake off, a slam has all but the shake", () => {
  screenShake.set(false);
  const { play } = open({ trick: 2 });
  play({ moment: DECIDER });
  vi.advanceTimersByTime(STRIKE_AT);
  expect(pen.drawn()).toBeGreaterThan(200);
  const seen = watch(1500, () => ({ stage: document.querySelector<HTMLElement>(".fixedStage")!.style.getPropertyValue("translate"), other: moved("other") }));
  expect(seen.filter(({ stage }) => stage !== "")).toEqual([]);
  expect(Math.max(...seen.map(({ other }) => other))).toBeGreaterThan(2);
});
