// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Playing } from "../../lib/audio/soundEffects";
import { soundEffects } from "../../lib/audio/soundEffects";
import type { SlamFx } from "../../lib/slam/effects/slamFx";
import type { SlamMoment } from "../../lib/slam/moment";
import { SlamPlayer, type SlamCue, type SlamPlay } from "../../lib/slam/player";
import { flightOf } from "../../lib/slam/throw";
import { tableEffects } from "../../lib/tableEffects";
import { holdClock, setTable, stubPen, stubPlaces, wantMotion } from "./table";

/** What is heard of a slam: one with sounds of its own has them with its picture, and all others the knock of the table. */

const CRYSTAL = "reward.slam.crystal";
/** Set by a test: the drawing of the strike fails. */
const drawing = vi.hoisted(() => ({ fails: false }));

/** A slam that sounds as that of the crystal does. */
vi.mock("../../lib/slam/effects", async (original) => {
  const { slamFx } = await original<typeof import("../../lib/slam/effects")>();
  const loud: SlamFx = {
    ...slamFx("slam.frost")!,
    air: 230,
    before: () => undefined,
    strike: (stage) => {
      if (drawing.fails) throw new Error("no picture");
      slamFx("slam.frost")!.strike(stage);
    },
    sounds: { before: "slamBreath", strike: "slamStrike", shortMs: 1_330 }
  };
  return { slamFx: (item: string | null | undefined) => (item === "reward.slam.crystal" ? loud : slamFx(item)) };
});

const TRUMP: SlamMoment = { power: 0.75, shake: "light", reach: "trickAndHand" };
const STRIKE_AT = flightOf(230);
const STORE = ["slam.emerald-wave", "slam.gold-sparks", "slam.lightning", "slam.frost", "slam.phoenix", "slam.nebula"];

let begun = 0;
let heard: { readonly name: string; readonly at: number; readonly how: Playing }[];
const names = () => heard.map(({ name }) => name);
/** What sounds and is not cut off. */
const goesOn = () => heard.filter(({ how }) => how.signal?.aborted !== true).map(({ name }) => name);

function open(options: Parameters<typeof setTable>[0] = {}) {
  setTable(options);
  const [canvas, flash] = [document.createElement("canvas"), document.createElement("div")];
  document.body.append(flash, canvas);
  const cues: SlamCue[] = [];
  const player = new SlamPlayer(document.getElementById("room")!, { canvas, pen: stubPen().pen, flash }, (cue) => cues.push(cue));
  const play = (more: Partial<SlamPlay> = {}) => {
    begun = performance.now();
    player.play({ effect: CRYSTAL, moment: TRUMP, nth: options.trick ?? 1, from: { centre: { x: 600, y: 900 }, width: 80, height: 144 }, ...more });
  };
  return { player, play, told: () => cues.map(({ cue, own, tone }) => [cue, own === true, tone]) };
}

beforeEach(() => {
  holdClock();
  wantMotion(true);
  stubPlaces();
  heard = [];
  vi.spyOn(soundEffects, "play").mockImplementation((name, how = {}) => void heard.push({ name, at: performance.now() - begun, how }));
  vi.spyOn(soundEffects, "loadSound").mockReturnValue(undefined);
});

afterEach(() => {
  drawing.fails = false;
  tableEffects.set(true);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("a slam with sounds of its own", () => {
  it("draws breath in the air and strikes with its tile, in place of the knock", () => {
    const { play, told } = open();
    play();
    vi.advanceTimersByTime(STRIKE_AT);
    expect(names()).toEqual(["slamBreath", "slamStrike"]);
    const [breath, strike] = heard;
    expect(breath!.at).toBeGreaterThanOrEqual(198);
    expect(breath!.at).toBeLessThan(198 + 17);
    expect(strike!.at).toBe(STRIKE_AT);
    expect(strike!.how.lasts).toBeUndefined();
    expect(told()).toEqual([["landed", true, undefined]]);
  });

  it("has them at hand as its tile is thrown, for a page that no table is on", () => {
    const { play } = open();
    play();
    expect(vi.mocked(soundEffects.loadSound).mock.calls.flat()).toEqual(["slamBreath", "slamStrike"]);
  });

  it("is heard to its end, longer than it is seen", () => {
    const { play } = open();
    play();
    vi.advanceTimersByTime(8_000);
    expect(vi.getTimerCount()).toBe(0);
    expect(goesOn()).toEqual(["slamBreath", "slamStrike"]);
  });

  it("goes on under the plain tile after it", () => {
    const { player, play } = open();
    play();
    vi.advanceTimersByTime(STRIKE_AT + 100);
    document.querySelector("section")!.insertAdjacentHTML("beforeend", '<div class="playedTileWithLabel"><span class="dominoTile" data-at="692,500"></span></div>');
    player.follow();
    play({ effect: undefined, moment: null, nth: 2 });
    vi.advanceTimersByTime(100);
    expect(goesOn()).toEqual(["slamBreath", "slamStrike"]);
  });

  it("goes out with its picture: for the next slam, a window, a hidden page, and when its tile is taken away", () => {
    const ends: readonly ((table: ReturnType<typeof open>) => void)[] = [
      ({ play }) => play({ nth: 2 }),
      ({ player }) => player.send({ type: "roundEnd" }),
      ({ player }) => player.send({ type: "away" }),
      ({ player }) => player.stop(),
      ({ player }) => {
        document.querySelector(".playedTileWithLabel")!.remove();
        player.follow();
      }
    ];
    for (const end of ends) {
      heard = [];
      const table = open();
      table.play();
      vi.advanceTimersByTime(STRIKE_AT + 100);
      expect(goesOn()).toEqual(["slamBreath", "slamStrike"]);
      end(table);
      expect(goesOn()).toEqual([]);
      expect(heard.every(({ how }) => how.fade === 400)).toBe(true);
      table.player.stop();
      document.body.innerHTML = "";
    }
  });

  it("does not strike when it is cut off in the air: its breath goes out, and the tile knocks", () => {
    const { player, play, told } = open();
    play();
    vi.advanceTimersByTime(400);
    player.send({ type: "cut" });
    vi.advanceTimersByTime(2_000);
    expect([names(), goesOn(), told()]).toEqual([["slamBreath"], [], [["landed", false, undefined]]]);
  });

  it("has neither its breath nor what comes after its height for who wants less motion", () => {
    wantMotion(false);
    const { play, told } = open();
    play();
    expect(heard).toMatchObject([{ name: "slamStrike", at: 0, how: { lasts: 1_330 } }]);
    expect(told()).toEqual([["landed", true, undefined]]);
  });

  it("is a tile laid down where the effects are off, where the table does not show it, and where it cannot be drawn", () => {
    vi.spyOn(console, "error").mockReturnValue(undefined);
    tableEffects.set(false);
    const off = open();
    off.play();
    tableEffects.set(true);
    const unseen = open();
    unseen.play({ nth: 3 });
    vi.advanceTimersByTime(3_000);
    expect([names(), off.told(), unseen.told()]).toEqual([[], [["landed", false, undefined]], [["landed", false, undefined]]]);
    drawing.fails = true;
    const broken = open();
    broken.play();
    vi.advanceTimersByTime(3_000);
    expect([names(), broken.told()]).toEqual([["slamBreath"], [["landed", false, undefined]]]);
  });
});

describe("a slam of the store", () => {
  it.each(STORE)("%s has the knock of the table, and nothing else is heard or loaded", (effect) => {
    const { play, told } = open();
    play({ effect });
    vi.advanceTimersByTime(8_000);
    expect([names(), vi.mocked(soundEffects.loadSound).mock.calls, told()]).toEqual([[], [], [["landed", false, undefined]]]);
  });
});

describe("the glass of a tile", () => {
  it("is told of with its knock, and not where a slam is seen", () => {
    const { play, told } = open();
    play({ effect: undefined, moment: null, tone: 2 });
    play({ effect: "slam.frost", moment: null, tone: 1 });
    play({ tone: 1.4983 });
    vi.advanceTimersByTime(8_000);
    play({ effect: "slam.frost", tone: 1.4983 });
    vi.advanceTimersByTime(8_000);
    expect(told()).toEqual([["landed", false, 2], ["landed", false, 1], ["landed", true, undefined], ["landed", false, undefined]]);
    tableEffects.set(false);
    play({ tone: 1.4983 });
    expect(told().at(-1), "the slam is not seen").toEqual(["landed", false, 1.4983]);
  });

  it("is that of the tile that lands, also behind a slam that still flies", () => {
    const { play, told } = open();
    play({ tone: 0.6674 });
    vi.advanceTimersByTime(100);
    for (const tone of [1, undefined, 2]) play({ effect: undefined, moment: null, tone });
    expect(told()).toEqual([]);
    vi.advanceTimersByTime(STRIKE_AT);
    expect(told()).toEqual([["landed", true, undefined], ["landed", false, 1], ["landed", false, undefined], ["landed", false, 2]]);
  });
});
