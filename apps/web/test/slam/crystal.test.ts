// @vitest-environment happy-dom
import type { DominoTile } from "@domino-poker/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { soundEffects } from "../../lib/audio/soundEffects";
import { crown, SHORT } from "../../lib/crystal/slamPicture";
import { BEDS, CROWN, SPLINTERS } from "../../lib/crystal/slamStones";
import { Air } from "../../lib/slam/air";
import { slamFx } from "../../lib/slam/effects";
import { classicSlam, PASS_SLAM, slamMoment, type PokerTable, type SlamMoment } from "../../lib/slam/moment";
import { SlamPlayer, type SlamPlay } from "../../lib/slam/player";
import { flightOf } from "../../lib/slam/throw";
import { CRYSTAL_STONES_SHEET } from "../../lib/store/shopArt";
import { screenShake, tableEffects } from "../../lib/tableEffects";
import { holdClock, setTable, styles, stubPen, stubPlaces, tile as tileOf, wantMotion } from "./table";

/** The slam that a team's crystal opens: all of it where the game has a great moment, and a short one everywhere else. */

const pictures = vi.hoisted(() => ({ asked: [] as string[], fail: false }));
vi.mock("../../lib/slam/picture", () => ({
  loadPicture: async (src: string) => {
    pictures.asked.push(src);
    if (pictures.fail) throw new Error("no line");
    return new Image();
  }
}));

const CRYSTAL = "reward.slam.crystal";
const TRUMP: SlamMoment = { power: 0.75, shake: "light", reach: "trickAndHand" };
const TOP: SlamMoment = { power: 1, shake: "full", reach: "table" };
const DECIDER: SlamMoment = { power: 1.25, shake: "strong", reach: "table" };
/** From the play to the strike. */
const FLIGHT = { whole: flightOf(230), short: flightOf(0) };

/** Every stone is a picture on one sheet, and is known by the corner of its own there. */
const cornersOf = (cuts: readonly (readonly [x: number, y: number, ...rest: number[]])[]): ReadonlySet<string> => new Set(cuts.map(([x, y]) => `${x} ${y}`));
const [CROWN_STONES, BED_STONES] = [cornersOf(CROWN), cornersOf(BEDS)];

/** A pen that draws nothing, and tells what it was asked for since the last look. */
function toldPen() {
  let told: { readonly name: string; readonly args: readonly unknown[] }[] = [];
  const own: Record<string, unknown> = {};
  const pen = new Proxy(own, {
    get: (_, name: string) => (name in own ? own[name] : (...args: unknown[]) => (told.push({ name, args }), name.endsWith("Gradient") ? { addColorStop: () => undefined } : undefined)),
    set: (_, name: string, value) => ((own[name] = value), true)
  }) as unknown as CanvasRenderingContext2D;
  const stones = (among: ReadonlySet<string>): number => told.filter(({ name, args }) => name === "drawImage" && args.length === 9 && among.has(`${String(args[1])} ${String(args[2])}`)).length;
  return {
    pen,
    /** Stones of the crown and of the beds, splinters, cracks, rings, and the darkness round the tile, which alone fades from the tile to the corners. */
    look: () => {
      const seen = { crown: stones(CROWN_STONES), beds: stones(BED_STONES), splinters: told.filter(({ name, args }) => name === "drawImage" && args[3] === SPLINTERS[0]![2] && args[2] === 0).length, ways: told.filter(({ name }) => name === "moveTo").length, rings: told.filter(({ name }) => name === "ellipse").length, dark: told.filter(({ name }) => name === "createRadialGradient").length, all: told.length };
      told = [];
      return seen;
    }
  };
}

let begun = 0;
let heard: { readonly name: string; readonly at: number; readonly lasts: number | undefined }[];

function open(options: Parameters<typeof setTable>[0] = {}, Player = SlamPlayer) {
  setTable(options);
  const [canvas, flash] = [document.createElement("canvas"), document.createElement("div")];
  document.body.append(flash, canvas);
  const landed: number[] = [];
  // Whatever is drawn once, on a canvas of its own, is drawn with this one.
  stubPen();
  const { pen, look } = toldPen();
  const player = new Player(document.getElementById("room")!, { canvas, pen, flash }, ({ cue }) => void (cue === "landed" && landed.push(performance.now() - begun)));
  const play = (more: Partial<SlamPlay> = {}) => {
    begun = performance.now();
    heard = [];
    landed.length = 0;
    player.play({ effect: CRYSTAL, moment: TOP, nth: options.trick ?? 1, from: { centre: { x: 600, y: 900 }, width: 80, height: 144 }, ...more });
  };
  /** Which form the last one has, by what is heard of it and when its tile lands. */
  const form = () => {
    vi.advanceTimersByTime(FLIGHT.whole);
    const seen = JSON.stringify([landed, heard.map(({ name, lasts }) => [name, lasts === undefined])]);
    if (seen === JSON.stringify([[FLIGHT.whole], [["slamBreath", true], ["slamStrike", true]]])) return "whole";
    if (seen === JSON.stringify([[FLIGHT.short], [["slamStrike", false]]])) return "short";
    return seen === "[[0],[]]" ? "none" : seen;
  };
  /** The table draws itself anew without its trick. */
  const take = () => {
    document.querySelector("section")!.innerHTML = "";
    player.follow();
  };
  return { player, play, canvas, flash, landed, form, look, take };
}

beforeEach(() => {
  holdClock();
  wantMotion(true);
  stubPlaces();
  heard = [];
  pictures.asked = [];
  vi.spyOn(soundEffects, "play").mockImplementation((name, how = {}) => void heard.push({ name, at: performance.now() - begun, lasts: how.lasts }));
  vi.spyOn(soundEffects, "loadSound").mockReturnValue(undefined);
});

afterEach(() => {
  tableEffects.set(true);
  screenShake.set(true);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

const tile = (label: string): DominoTile => ({ side1: Number(label[0]), side2: Number(label[2]) });
const trick = (...before: string[]): PokerTable => ({ trick: before.map(tile), seats: [1, 1, 1, 1].map((taken) => ({ bid: 2, taken })), taker: null });
/** Seat 0 takes the trick, and has `taken` of its bid of 2 with it. */
const taking = (taken: number): PokerTable => ({ trick: ["5-3", "5-2", "4-5"].map(tile), seats: [{ bid: 2, taken }, ...[0, 0, 1].map((other) => ({ bid: 5, taken: other }))], taker: 0 });

describe("Crystal Slam", () => {
  it("is what who wears it slams with; an item nobody knows is the plain knock", () => {
    expect(slamFx(CRYSTAL)).toBeDefined();
    expect([slamFx("reward.slam.nope"), slamFx("slam.crystal"), slamFx(undefined), slamFx(null)]).toEqual([undefined, undefined, undefined, undefined]);
    const { play, form } = open();
    play({ effect: "reward.slam.nope" });
    expect(form()).toBe("none");
  });

  it.each<[string, SlamMoment | null, "whole" | "short" | "none"]>([
    ["0-0", slamMoment(tile("0-0"), trick()), "whole"],
    ["1-1 on another suit", slamMoment(tile("1-1"), trick("5-3")), "whole"],
    ["a trump over the trumps before it", slamMoment(tile("1-6"), trick("1-2", "1-5")), "whole"],
    ["a plain tile that breaks its taker's bid", slamMoment(tile("5-6"), taking(3)), "whole"],
    ["an ace that breaks its taker's bid", slamMoment(tile("5-5"), taking(3)), "whole"],
    ["a trump that beats none", slamMoment(tile("1-3"), trick("5-3")), "short"],
    ["a trump under a better one", slamMoment(tile("1-2"), trick("1-6")), "short"],
    ["an ace", slamMoment(tile("6-6"), trick("6-3")), "short"],
    ["a plain tile", slamMoment(tile("5-3"), trick("5-2")), "none"],
    ["the tile that wins a round of Classic Domino or All Fives", classicSlam({ double: false, passes: false, wins: true }), "whole"],
    ["a double that wins it", classicSlam({ double: true, passes: true, wins: true }), "whole"],
    ["a tile after which the next must pass", PASS_SLAM, "short"],
    ["a double in the line", classicSlam({ double: true, passes: false, wins: false }), "short"],
    ["a plain tile of the line", classicSlam({ double: false, passes: false, wins: false }), "none"]
  ])("comes down for %s in the form of its moment", (_, moment, expected) => {
    const { play, form } = open();
    play({ moment });
    expect(form()).toBe(expected);
  });
});

describe("two great moments soon after one another", () => {
  it("give one whole Crystal Slam and a short one, whoever plays them, and a whole one again after six seconds", () => {
    const { play, form } = open();
    const forms = [0, 800, 4_400, 800].map((later) => {
      vi.advanceTimersByTime(Math.max(0, later - FLIGHT.whole));
      play();
      return form();
    });
    // 725 ms pass while a form is looked at: the last is 6000 ms after the first.
    expect(forms).toEqual(["whole", "short", "short", "whole"]);
  });

  it("are both whole where it is only shown, as in the store", () => {
    const { play, form } = open();
    expect([0, 1, 2].map(() => (play({ onShow: true }), form()))).toEqual(["whole", "whole", "whole"]);
  });

  it("are not two where nobody saw the first: the page was hidden", () => {
    const { player, play, form } = open();
    player.send({ type: "away" });
    play();
    vi.advanceTimersByTime(500);
    expect(heard).toEqual([]);
    player.send({ type: "back", until: performance.now() });
    play();
    expect(form()).toBe("whole");
  });

  it("are two for the table alone: a short one between them does not put the next whole one off", () => {
    const { play, form } = open();
    play({ moment: TRUMP });
    expect(form()).toBe("short");
    play();
    expect(form()).toBe("whole");
  });
});

/** The stones have come: they are asked for by the first slam. */
async function withStones(options?: Parameters<typeof open>[0]): Promise<ReturnType<typeof open>> {
  const table = open(options);
  await slamFx(CRYSTAL)!.load!();
  return table;
}

/** Every picture of the next `ms`, by what `look` sees on it. */
function watch<T>(ms: number, look: () => T): T[] {
  return Array.from({ length: Math.ceil(ms / 16) }, () => (vi.advanceTimersByTime(16), look()));
}
const most = (seen: readonly Record<"crown" | "beds" | "splinters" | "ways" | "dark", number>[]) => Object.fromEntries((["crown", "beds", "splinters", "ways", "dark"] as const).map((what) => [what, Math.max(...seen.map((each) => each[what]))]));

describe("what is seen of it", () => {
  it("whole: a dark table, cracks, all the crown and beds on the cracks; short: the crown alone, on a light table", async () => {
    const { play, look } = await withStones();
    look();
    play();
    const pictures = watch(FLIGHT.whole + 2_600, look);
    const whole = most(pictures);
    // The beds grow where a crack has come: the crown is there before the first of them.
    expect(pictures.find(({ crown }) => crown > 0)!.beds).toBe(0);
    vi.advanceTimersByTime(3_000);
    look();
    play({ moment: TRUMP });
    const short = most(watch(FLIGHT.short + 1_200, look));
    expect(whole.crown).toBeGreaterThanOrEqual(CROWN.length);
    expect(short.crown).toBeGreaterThanOrEqual(CROWN.length);
    expect([whole.beds! > 0, whole.ways! > 20, whole.dark! > 0]).toEqual([true, true, true]);
    expect([short.beds, short.ways, short.dark]).toEqual([0, 0, 0]);
  });

  it("before its strike the table gets dark and cracks, and no stone is there yet", async () => {
    const { play, look } = await withStones();
    play();
    const seen = most(watch(FLIGHT.whole - 20, look));
    expect([seen.crown, seen.beds, seen.ways! > 0, seen.dark! > 0]).toEqual([0, 0, true, true]);
    // The strike ends its breath: for an instant everything stands still, and no crack has come out from under the tile yet.
    vi.advanceTimersByTime(20);
    look();
    expect(watch(48, look).map(({ ways }) => ways)).toEqual([0, 0, 0]);
  });

  it("the last stone is gone some 900 ms after the strike of a short one, and after two seconds of a whole one", async () => {
    const { play, look } = await withStones();
    const lastStone = (more: Partial<SlamPlay>, flight: number): number => {
      play(more);
      vi.advanceTimersByTime(flight);
      look();
      const seen = watch(3_000, look).map(({ crown }) => crown > 0);
      vi.advanceTimersByTime(3_000);
      return seen.lastIndexOf(true) * 16;
    };
    const short = lastStone({ moment: TRUMP }, FLIGHT.short);
    expect(short).toBeGreaterThan(700);
    expect(short).toBeLessThan(950);
    const whole = lastStone({}, FLIGHT.whole);
    expect(whole).toBeGreaterThan(1_500);
    expect(whole).toBeLessThan(2_000);
  });

  it("the tile alone is carried: it is seen larger while the crown stands, without the name beside it, and then as before", () => {
    const { play, canvas } = open({ trick: 2 });
    tileOf("trick 2").insertAdjacentHTML("afterend", '<span id="name">Marta</span>');
    const name = document.getElementById("name")!;
    const before = styles();
    const size = (name = "trick 2") => Number(/^[\d.]+/u.exec(tileOf(name).style.getPropertyValue("scale") || "1")![0]);
    play();
    vi.advanceTimersByTime(FLIGHT.whole + 80 + 1_200);
    expect([size() > 1.1, size() < 1.3, size("trick 1") < 1.02, name.style.opacity]).toEqual([true, true, true, "0"]);
    // The name is there again with the gold, before all is over.
    vi.advanceTimersByTime(700);
    expect([canvas.dataset.on, name.style.opacity]).toEqual(["", ""]);
    vi.advanceTimersByTime(4_000);
    expect(styles()).toEqual(before);
    // The short one lets it down softly too, though nothing else is seen by then.
    play({ moment: TRUMP });
    vi.advanceTimersByTime(FLIGHT.short + 80 + 700);
    const down = watch(1_000, size);
    expect(Math.max(...down.map((now, nth) => (nth === 0 ? 0 : down[nth - 1]! - now)))).toBeLessThan(0.05);
    expect([down[0]! > 1.1, down.at(-1), styles()]).toEqual([true, 1, before]);
  });

  it("without its pictures it is light and cracks, and nothing fails; they are asked for until they come", async () => {
    vi.resetModules();
    const { slamFx: fresh } = await import("../../lib/slam/effects");
    const { SlamPlayer: Fresh } = await import("../../lib/slam/player");
    pictures.fail = true;
    const told = vi.spyOn(console, "error");
    const { play, look, landed } = open({}, Fresh);
    play();
    vi.advanceTimersByTime(FLIGHT.whole + 100);
    look();
    const seen = most(watch(1_600, look));
    expect([landed.length, seen.crown, seen.beds, seen.ways! > 20, told.mock.calls]).toEqual([1, 0, 0, true, []]);
    pictures.fail = false;
    await fresh(CRYSTAL)!.load!();
    await fresh(CRYSTAL)!.load!();
    await fresh(CRYSTAL)!.short!.load!();
    expect(pictures.asked).toEqual([CRYSTAL_STONES_SHEET, CRYSTAL_STONES_SHEET]);
  });
});

it("on a phone half as many splinters fly, and the crown is the same", async () => {
  const seen: Record<string, ReturnType<typeof most>> = {};
  for (const phone of [false, true]) {
    const { player, play, look } = await withStones({ phone });
    play({ moment: TRUMP });
    vi.advanceTimersByTime(FLIGHT.short);
    look();
    seen[phone ? "phone" : "computer"] = most(watch(1_000, look));
    player.stop();
  }
  const { phone, computer } = seen as { phone: Record<string, number>; computer: Record<string, number> };
  expect(phone.crown).toBe(computer.crown);
  expect(computer.splinters).toBeGreaterThan(20);
  expect(phone.splinters! / computer.splinters!).toBeCloseTo(0.5, 1);
});

it("all of it is turned with a tile that lies on its side", () => {
  const turns = (lying: boolean): number => {
    const { pen } = toldPen();
    const turned = vi.fn();
    pen.rotate = turned;
    crown({ lying, share: 1 }, SHORT).draw(pen, 0, 0);
    return turned.mock.calls.filter(([by]) => by === Math.PI / 2).length;
  };
  expect([turns(true), turns(false)]).toEqual([1, 0]);
});

it("what lies on the slammed tile is not drawn under it as well", () => {
  const air = new Air(Math.random);
  const [under, on] = [vi.fn(), vi.fn()];
  air.mark({ age: 0, life: 1, draw: under });
  air.mark({ age: 0, life: 1, onTile: true, draw: on });
  air.draw(toldPen().pen);
  expect([under.mock.calls.length, on.mock.calls.length, air.onTile.map(({ draw }) => draw)]).toEqual([1, 0, [on]]);
});

describe("the limits it keeps", () => {
  it("four who wear it and play great tiles one after another: no flash above 0.42, and no more than three in a second", () => {
    const { play, flash } = open();
    const lit: number[] = [];
    let [before, brightest] = [0, 0];
    for (let nth = 0; nth < 12; nth++) {
      play({ moment: DECIDER });
      for (const seen of watch(800, () => Number(flash.style.opacity || 0))) {
        if (seen > before + 0.02) lit.push(performance.now());
        brightest = Math.max(brightest, seen);
        before = seen;
      }
    }
    expect(brightest).toBeGreaterThan(0);
    expect(brightest).toBeLessThanOrEqual(0.42);
    expect(lit.length).toBeGreaterThan(8);
    expect(Math.max(...lit.map((from) => lit.filter((at) => at >= from && at < from + 1_000).length))).toBeLessThanOrEqual(3);
  });

  it("for who wants less motion it is one light: nothing is loaded, drawn or moved, and the sound of its breath is not heard", () => {
    wantMotion(false);
    const asked = vi.spyOn(slamFx(CRYSTAL)!, "load");
    const { play, look, landed, flash } = open();
    const before = styles();
    look();
    play();
    expect([landed, heard.map(({ name, lasts }) => [name, lasts])]).toEqual([[0], [["slamStrike", 1_330]]]);
    expect(Number(flash.style.opacity)).toBeGreaterThan(0);
    const moves = watch(2_000, () => ["scale", "translate", "rotate"].some((way) => tileOf("trick 1").style.getPropertyValue(way) !== ""));
    expect([moves.includes(true), look().all, asked.mock.calls]).toEqual([false, 0, []]);
    expect([styles(), vi.getTimerCount()]).toEqual([before, 0]);
  });
});

describe("the next slam, which never waits for the one before", () => {
  const next = async (effect: string) => {
    const table = await withStones({ trick: 2 });
    table.play({ moment: TRUMP, nth: 2 });
    // The crown stands, and has not begun to break.
    vi.advanceTimersByTime(FLIGHT.short + 80 + 250);
    table.look();
    table.play({ effect, moment: TRUMP, nth: 2 });
    return table;
  };

  it.each([CRYSTAL, "slam.emerald-wave"])("%s is thrown at once, and until it strikes the crown breaks and falls back into its tile", async (effect) => {
    const { look, landed } = await next(effect);
    // The very first picture has it still: nothing is seen to vanish.
    expect(look().crown).toBeGreaterThan(CROWN.length / 2);
    const falling = watch(FLIGHT.short - 32, () => look().crown);
    expect(falling[0]).toBeGreaterThan(CROWN.length / 2);
    expect(falling.at(-1)).toBe(0);
    expect(landed).toEqual([]);
    vi.advanceTimersByTime(48);
    expect(landed).toEqual([FLIGHT.short]);
  });

  it("strikes on a table where nothing of a whole one before it is left, not even its ring of gold", async () => {
    const { play, look } = await withStones({ trick: 2 });
    play({ nth: 1, of: 2 });
    vi.advanceTimersByTime(FLIGHT.whole + 80 + 600);
    play({ moment: TRUMP });
    vi.advanceTimersByTime(FLIGHT.short - 48);
    look();
    expect(watch(32, look).map(({ rings }) => rings)).toEqual([1, 1]);
    vi.advanceTimersByTime(16 + 80 + 200);
    look();
    // Three waves of its own, and no fourth ring.
    expect(watch(32, look).map(({ rings }) => rings)).toEqual([3, 3]);
  });

  it("has nothing under it where the tile of the one before is gone", async () => {
    const { play, look, take, player } = await withStones({ trick: 2 });
    play();
    vi.advanceTimersByTime(FLIGHT.whole + 400);
    take();
    document.querySelector("section")!.innerHTML = '<div class="playedTileWithLabel"><span class="dominoTile" data-at="600,500"></span></div>';
    player.follow();
    look();
    play({ moment: TRUMP, nth: 1 });
    expect(watch(FLIGHT.short - 32, look).some(({ crown }) => crown > 0)).toBe(false);
  });

  it("leaves the table as it was, also when all of it ends in the middle", async () => {
    const { player, look, canvas } = await next(CRYSTAL);
    const rest = document.body.innerHTML;
    expect(rest).toContain("translate");
    vi.advanceTimersByTime(200);
    player.send({ type: "away" });
    expect([styles().filter((style) => style !== null), canvas.width, vi.getTimerCount()]).toEqual([["left: 0px;", "left: 0px;", "left: 1px;"], 0, 0]);
    look();
    vi.advanceTimersByTime(2_000);
    expect(look().all).toBe(0);
  });
});

describe("a Crystal Slam that ends before its time", () => {
  const nothing = (canvas: HTMLCanvasElement, flash: HTMLElement) => [canvas.dataset.on, canvas.getAttribute("style"), canvas.width, flash.dataset.on, flash.getAttribute("style"), vi.getTimerCount()];
  const NOTHING = [undefined, null, 0, undefined, null, 0];
  const MOMENTS = [["in its breath", 500], ["as it strikes", FLIGHT.whole + 40], ["with its crown whole", FLIGHT.whole + 780], ["as it falls back", FLIGHT.whole + 1_600]] as const;

  it.each(MOMENTS)("%s, as the page is hidden, the round ends or the player leaves, leaves nothing", async (_, after) => {
    for (const end of [(player: SlamPlayer) => player.send({ type: "away" }), (player: SlamPlayer) => player.send({ type: "cut" }), (player: SlamPlayer) => player.stop()]) {
      const { player, play, canvas, flash } = await withStones({ trick: 2 });
      const before = styles();
      play();
      vi.advanceTimersByTime(after);
      expect(canvas.dataset.on).toBe("");
      end(player);
      expect([styles(), nothing(canvas, flash)]).toEqual([before, NOTHING]);
    }
  });

  it.each(MOMENTS.slice(1))("%s, as its trick is taken, breaks at once, falls back where the tile was, and is gone within 700 ms", async (_, after) => {
    const { play, canvas, flash, look, take } = await withStones({ trick: 4 });
    play({ moment: DECIDER });
    vi.advanceTimersByTime(after);
    take();
    look();
    const seen = watch(680, () => look().crown);
    expect(seen[0]).toBeGreaterThan(0);
    // The stones fall back: they do not stand there and pale.
    expect(seen.at(-1)).toBe(0);
    vi.advanceTimersByTime(60);
    expect(nothing(canvas, flash)).toEqual(NOTHING);
    expect(styles().filter((style) => style !== null)).toEqual(["left: 0px;", "left: 0px;", "left: 1px;"]);
  });
});
