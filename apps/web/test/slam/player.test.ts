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
  const play = (more: Partial<SlamPlay> = {}) => player.play({ effect: "slam.gold-sparks", moment: TRUMP, nth: options.trick ?? 1, from: { centre: { x: 600, y: 900 }, width: 80, height: 144 }, ...more });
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

describe("a slam and the plain tile after it", () => {
  /** On a computer each new tile moves the row 46 px to the left, and lies at its right end. */
  const SLID = 46;
  const PLAIN = { effect: null, moment: null, from: null };
  /** The next tile comes on the table: the page draws it, and the player of the effects is told of it before anyone sees it. */
  function next({ player, play }: ReturnType<typeof open>, by = SLID) {
    const row = [...document.querySelectorAll<HTMLElement>("section [data-at]")];
    for (const element of row) element.dataset.at = `${Number.parseFloat(element.dataset.at!) - by},500`;
    const last = Number.parseFloat(row.at(-1)!.dataset.at!) + 92;
    document.querySelector("section")!.insertAdjacentHTML("beforeend", `<div class="playedTileWithLabel"><span class="dominoTile" data-at="${last},500" data-tile="trick ${row.length + 1}"></span></div>`);
    player.follow();
    play({ ...PLAIN, nth: row.length + 1 });
  }
  const laid = (element: HTMLElement, offsetWidth: number, offsetHeight: number) => Object.defineProperties(element, { offsetWidth: { value: offsetWidth }, offsetHeight: { value: offsetHeight } });
  /** Where a tile is seen, from left to right. */
  const seenAt = (name: string): number => Number.parseFloat(tile(name).dataset.at!) + Number.parseFloat(tile(name).style.getPropertyValue("translate") || "0");

  it("strikes at its own time in its new place, and gets there in one flight", () => {
    const room = open({ trick: 2 });
    room.play();
    vi.advanceTimersByTime(300);
    const before = seenAt("trick 2");
    next(room);
    expect(room.cues).toEqual([]);
    expect(seenAt("trick 2")).toBeCloseTo(before, 1);
    const way = watch(STRIKE_AT - 300 - 16, () => seenAt("trick 2"));
    // It never jumps: no picture brings it much farther than the one before.
    for (const [nth, x] of way.entries()) expect(Math.abs(x - (way[nth - 1] ?? before))).toBeLessThan(15);
    vi.advanceTimersByTime(16);
    expect(room.cues).toEqual(["landed", "landed"]);
    expect(seenAt("trick 2")).toBeCloseTo(692 - SLID, 0);
  });

  it("has everything drawn about the tile's new place in the same picture, and goes on to its end", () => {
    const room = open({ trick: 2 });
    room.play({ moment: DECIDER });
    vi.advanceTimersByTime(STRIKE_AT + 1000);
    const [before = 0] = pen.middle();
    expect(before).toBeCloseTo(692, 0);
    pen.reset();
    next(room);
    expect(pen.middle()[0]).toBeCloseTo(before - SLID, 0);
    expect(pen.drawn()).toBeGreaterThan(0);
    expect(room.cues).toEqual(["landed", "landed"]);
    expect(watch(160, () => room.canvas.dataset.on)).not.toContain(undefined);
    vi.advanceTimersByTime(6000);
    expect([room.canvas.dataset.on, vi.getTimerCount()]).toEqual([undefined, 0]);
    expect(styles().filter((style) => style !== null && /translate|scale|rotate/.test(style))).toEqual([]);
  });

  it("gives the plain tile no knock of its own, and one again once the slam is over", () => {
    const room = open({ trick: 1 });
    room.play({ moment: ACE });
    vi.advanceTimersByTime(STRIKE_AT + 100);
    next(room);
    expect(watch(200, () => tile("trick 2").style.getPropertyValue("scale")).filter((scale) => scale !== "")).toEqual([]);
    vi.advanceTimersByTime(4000);
    next(room);
    vi.advanceTimersByTime(64);
    expect(Number(tile("trick 3").style.getPropertyValue("scale"))).toBeCloseTo(0.96, 2);
  });

  it("is thrown though the plain tile came while the table still showed the trick before", () => {
    const { player, play, cues } = open({ trick: 4 });
    play({ nth: 1 });
    vi.advanceTimersByTime(200);
    play({ ...PLAIN, nth: 2 });
    setTable({ trick: 2 });
    player.follow();
    vi.advanceTimersByTime(16 + 200);
    expect(moved("trick 1")).toBeGreaterThan(0);
    expect(cues).toEqual([]);
    vi.advanceTimersByTime(STRIKE_AT);
    expect(cues).toEqual(["landed", "landed"]);
  });

  it("tells of its landing at once when its tile is gone from under it in the air", () => {
    const { player, play, cues, canvas } = open({ trick: 2 });
    play();
    vi.advanceTimersByTime(STRIKE_AT - 100);
    tile("trick 2").parentElement!.remove();
    player.follow();
    expect([cues, canvas.dataset.on, vi.getTimerCount()]).toEqual([["landed"], undefined, 0]);
  });

  it.each([
    ["has another size", () => laid(tile("trick 2"), 60, 108)],
    ["is turned", () => laid(tile("trick 2"), 144, 80)]
  ])("ends at once when its tile %s, and tells of its landing if it was still in the air", (_, change) => {
    for (const at of [STRIKE_AT - 100, STRIKE_AT + 100]) {
      const { player, play, cues, canvas } = open({ trick: 2 });
      play();
      vi.advanceTimersByTime(at);
      change();
      player.follow();
      expect([cues, canvas.dataset.on, vi.getTimerCount()]).toEqual([["landed"], undefined, 0]);
      expect(styles().filter((style) => style !== null && /translate/.test(style))).toEqual([]);
    }
  });

  it("burns on over the next trick's first tile, which the table does not show yet", () => {
    const { play, cues, canvas } = open({ trick: 4 });
    play({ moment: DECIDER });
    vi.advanceTimersByTime(STRIKE_AT + 200);
    const lies = moved("trick 4");
    play({ ...PLAIN, nth: 1 });
    vi.advanceTimersByTime(48);
    // Nothing takes it up in the air again.
    expect(moved("trick 4")).toBeLessThan(lies + 5);
    expect([cues, canvas.dataset.on]).toEqual([["landed"], ""]);
  });
});

describe("a slam whose trick is taken off the table", () => {
  /** A portal's tile hangs for longer than the others. */
  const strikeOf = (effect: string): number => STRIKE_AT + (effect === "slam.nebula" ? 640 : 0);
  const taken = (effect: string) => {
    const { player, play, cues, canvas } = open({ trick: 4 });
    const before = styles();
    play({ effect, moment: DECIDER });
    vi.advanceTimersByTime(strikeOf(effect) + 400);
    document.querySelector("section")!.innerHTML = "";
    player.follow();
    const seen = () => Number(canvas.style.opacity || 1);
    return { player, play, cues, canvas, seen, rest: before.filter((_, nth) => nth < 2 || nth >= 2 + 2 * 4) };
  };

  it.each(["slam.nebula", "slam.phoenix", "slam.gold-sparks"])("%s burns out over it, weaker with every picture, and is gone within 700 ms", (effect) => {
    const { canvas, seen, rest } = taken(effect);
    // The tiles are back in the very picture in which the trick is gone.
    expect(styles()).toEqual(rest);
    expect(canvas.dataset.on).toBe("");
    const middle = pen.middle();
    pen.reset();
    const fading = watch(640, seen);
    expect(pen.drawn()).toBeGreaterThan(0);
    expect(pen.middle()).toEqual(middle);
    expect(fading).toEqual([...fading].sort((a, b) => b - a));
    expect(fading.at(-1)).toBeLessThan(0.15);
    expect(styles()).toEqual(rest);
    vi.advanceTimersByTime(100);
    expect([canvas.dataset.on, canvas.getAttribute("style"), vi.getTimerCount()]).toEqual([undefined, null, 0]);
  });

  it("goes on when the table is drawn again, and when the next trick begins with a plain tile", () => {
    const { player, play, canvas, seen, cues } = taken("slam.nebula");
    document.querySelector("section")!.innerHTML = '<div class="playedTileWithLabel"><span class="dominoTile" data-at="600,500" data-tile="next"></span></div>';
    player.follow();
    play({ effect: null, moment: null, nth: 1, from: null });
    vi.advanceTimersByTime(200);
    expect([canvas.dataset.on, cues]).toEqual(["", ["landed", "landed"]]);
    expect(seen()).toBeLessThan(0.8);
    expect(moved("next")).toBe(0);
  });

  it("is over at once for the next slam and for a window", () => {
    const { player, canvas } = taken("slam.nebula");
    player.send({ type: "roundEnd" });
    expect([canvas.dataset.on, canvas.getAttribute("style")]).toEqual([undefined, null]);
    const next = taken("slam.nebula");
    document.querySelector("section")!.innerHTML = '<div class="playedTileWithLabel"><span class="dominoTile" data-at="600,500" data-tile="next"></span></div>';
    next.play({ nth: 1 });
    expect([next.canvas.dataset.on, next.seen()]).toEqual(["", 1]);
    expect(moved("next")).toBeCloseTo(400, 0);
  });
});

describe("a tile that Lightning turns up", () => {
  /** From the strike to the arc: 520 ms, and the instant for which everything stands still as the tile hits. */
  const ARC = 585;
  const LIGHTNING_AT = 555;
  const open46 = (phone: boolean): string =>
    `<span class="revealedTile ${phone ? "onPhone" : ""}" data-revealed="4-6" data-at="100,500" data-tile="open"><span class="revealedSides" data-at="100,500" data-tile="sides"><span class="hiddenTile"></span><span class="dominoTile"></span></span></span>`;
  const strike = ({ phone = false, own = false, show = true } = {}) => {
    const table = open({ trick: 2, phone });
    const lineTo = vi.fn();
    (pen.pen as { lineTo: unknown }).lineTo = lineTo;
    table.play({ effect: "slam.lightning", nth: 2, hit: "4-6" });
    vi.advanceTimersByTime(LIGHTNING_AT);
    // The table turns it up as it hears of the strike.
    if (own) tile("hand 1").parentElement!.dataset.revealed = "4-6";
    else if (show) tile("other").outerHTML = open46(phone);
    table.player.follow();
    /** An arc went to a place, counted from the slammed tile's, or as near it as a tile that jumps is. */
    const struckAt = (x: number, y: number): boolean => lineTo.mock.calls.some(([toX, toY]) => Math.hypot(toX - x, toY - y) < 60);
    return { ...table, struckAt };
  };
  const side = (): string | undefined => tile("open").dataset.turn;
  const wide = (): number => Number.parseFloat(tile("sides").style.getPropertyValue("scale") || "1");

  it("shows its back until the arc is there, turns over, and lies open without a trace", () => {
    const { struckAt } = strike();
    expect(side()).toBe("back");
    vi.advanceTimersByTime(ARC - 60);
    expect([side(), wide(), struckAt(-592, 0)]).toEqual(["back", 1, false]);
    vi.advanceTimersByTime(90);
    // The slammed tile lies at 692, the open one at 100.
    expect([side(), struckAt(-592, 0)]).toEqual(["back", true]);
    const turning = watch(700, () => [side(), wide()] as const);
    const sides = turning.map(([seen]) => seen);
    expect([...new Set(sides)]).toEqual(["back", "face", undefined]);
    expect(Math.min(...turning.map(([, width]) => width))).toBeLessThan(0.2);
    vi.advanceTimersByTime(4000);
    expect([side(), tile("sides").getAttribute("style"), tile("open").getAttribute("style")]).toEqual([undefined, null, null]);
  });

  it("comes to its place on a phone, where no back lay before", () => {
    strike({ phone: true });
    const seen = (): number => Number(tile("sides").style.opacity || 1);
    expect(seen()).toBeLessThan(0.1);
    vi.advanceTimersByTime(165);
    expect(seen()).toBeGreaterThan(0.3);
    expect(seen()).toBeLessThan(0.7);
    vi.advanceTimersByTime(200);
    expect([seen(), side()]).toEqual([1, "back"]);
    vi.advanceTimersByTime(4000);
    expect(tile("sides").getAttribute("style")).toBeNull();
  });

  it("is struck in the player's own hand, and gets its light as the arc is there", () => {
    const { struckAt } = strike({ own: true });
    const button = tile("hand 1").parentElement!;
    expect(button.dataset.turn).toBe("back");
    vi.advanceTimersByTime(ARC + 200);
    expect([struckAt(-92, 400), button.dataset.turn]).toEqual([true, undefined]);
    vi.advanceTimersByTime(4000);
    expect([button.dataset.turn, tile("hand 1").getAttribute("style")]).toEqual([undefined, null]);
  });

  it.each([
    ["the page is hidden", (player: SlamPlayer) => player.send({ type: "away" })],
    ["a window opens", (player: SlamPlayer) => player.send({ type: "roundEnd" })],
    ["the trick is taken", (player: SlamPlayer) => {
      document.querySelector("section")!.innerHTML = "";
      player.follow();
    }]
  ])("lies open at once when %s before it has turned", (_, happen) => {
    for (const at of [100, ARC + 200]) {
      const { player } = strike();
      vi.advanceTimersByTime(at);
      happen(player);
      expect([side(), tile("sides").getAttribute("style"), tile("open").getAttribute("style")]).toEqual([undefined, null, null]);
    }
  });

  it("is never covered for who wants less motion", () => {
    wantMotion(false);
    strike();
    expect(side()).toBeUndefined();
  });

  it("is not waited for when the table shows none", () => {
    const { canvas, struckAt } = strike({ show: false });
    vi.advanceTimersByTime(3_000);
    expect([canvas.dataset.on, struckAt(-592, 0)]).toEqual([undefined, false]);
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

describe("what an effect does to the tiles around", () => {
  /** When it strikes: some hang in the air for longer. */
  const strikes = (effect: string) => STRIKE_AT + ({ "slam.lightning": 60, "slam.phoenix": 40, "slam.nebula": 640 }[effect] ?? 0);

  it.each(["slam.lightning", "slam.frost", "slam.phoenix", "slam.nebula"])("%s strikes after its own flight, and leaves nothing behind", (effect) => {
    const { play, cues, canvas } = open({ trick: 3 });
    const before = styles();
    play({ effect, moment: DECIDER });
    vi.advanceTimersByTime(strikes(effect) - 5);
    expect(cues).toEqual([]);
    vi.advanceTimersByTime(10);
    expect(cues).toEqual(["landed"]);
    vi.advanceTimersByTime(8000);
    expect([styles(), canvas.dataset.on, vi.getTimerCount()]).toEqual([before, undefined, 0]);
  });

  it("the ice holds them where they are until it breaks, and lets them go then", () => {
    screenShake.set(false);
    const { play } = open({ trick: 2 });
    play({ effect: "slam.frost" });
    vi.advanceTimersByTime(STRIKE_AT);
    expect(Math.max(...watch(740, () => moved("trick 1")))).toBe(0);
    expect(Math.max(...watch(400, () => moved("trick 1")))).toBeGreaterThan(3);
  });

  it("the portal draws them in while its tile still hangs, and the player's hand less", () => {
    screenShake.set(false);
    const { play, cues } = open({ trick: 4 });
    play({ effect: "slam.nebula" });
    vi.advanceTimersByTime(198);
    const seen = watch(900, () => ({ x: Number.parseFloat(tile("trick 1").style.getPropertyValue("translate") || "0"), hand: moved("hand 1") }));
    expect(cues).toEqual([]);
    // The tile it hangs over lies to the right of the other.
    expect(Math.max(...seen.map(({ x }) => x))).toBeGreaterThan(5);
    expect(Math.max(...seen.map(({ hand }) => hand))).toBeLessThan(Math.max(...seen.map(({ x }) => x)));
  });
});

describe("a slam in a line", () => {
  /** Five tiles on a phone's Classic table, `at` the place each has when the line has made room for them; the page still shows them elsewhere. */
  function line() {
    document.getElementById("room")!.innerHTML = `<div class="classicPhone" data-at="960,540"><div class="classicLine">${[0, 1, 2, 3, 4]
      .map((nth) => `<span class="classicLineTile lying" data-tile="${nth}" data-at="10,10" style="left: ${200 + nth * 40}px; top: 500px; font-size: 20px;"></span>`)
      .join("")}</div><button class="classicHandTile"><span class="classicTile" data-tile="mine" data-at="960,900"></span></button></div>`;
  }
  const push = (reach: "beside" | "line") => {
    screenShake.set(false);
    const { play } = open();
    line();
    play({ moment: { power: 1, shake: "none", reach }, nth: 1, of: 5, from: null });
    vi.advanceTimersByTime(STRIKE_AT);
    const seen = watch(1500, () => ["1", "2", "3", "4", "mine"].map(moved));
    return ["1", "2", "3", "4", "mine"].map((_, nth) => {
      const farthest = Math.max(...seen.map((now) => now[nth]!));
      return { farthest, at: seen.findIndex((now) => now[nth]! > 0.05) };
    });
  };

  it("goes through all of it, from the tile's end to the other, and not through the hand", () => {
    const [first, second, third, fourth, mine] = push("line");
    for (const each of [first!, second!, third!, fourth!]) expect(each.farthest).toBeGreaterThan(0.5);
    expect(fourth!.farthest).toBeLessThan(first!.farthest);
    expect([second!.at >= first!.at, third!.at >= second!.at, fourth!.at > first!.at]).toEqual([true, true, true]);
    expect(mine!.farthest).toBe(0);
  });

  it("turned up in the player's hand, a tile is struck as a picture, and its button stays where a finger looks for it", () => {
    const { play, player } = open();
    line();
    play({ effect: "slam.lightning", moment: { power: 1, shake: "none", reach: "line" }, nth: 1, of: 5, from: null, hit: "4-6" });
    vi.advanceTimersByTime(555);
    const button = tile("mine").parentElement!;
    button.dataset.revealed = "4-6";
    player.follow();
    const seen = watch(1500, () => [moved("mine") > 0, button.getAttribute("style")] as const);
    expect(seen.some(([isStruck]) => isStruck)).toBe(true);
    expect(seen.every(([, style]) => style === null)).toBe(true);
  });

  it("moves only the tiles beside a double", () => {
    expect(push("beside").map(({ farthest }) => farthest > 0)).toEqual([true, true, false, false, false]);
  });
});

describe("a slam at a table with four arms", () => {
  /** In the order they came: a double, a tile on each of its four sides, and the slammed one after the tile at the right. */
  const CROSS = [
    ["double", 300, 480, ""], ["left", 258, 490, "lying"], ["right", 322, 490, "lying"], ["up", 300, 438, ""], ["down", 300, 522, ""], ["slammed", 364, 490, "lying"]
  ] as const;
  const OTHERS = ["right", "double", "left", "up", "down"];
  /** When each of the others was first seen to move; -1: never. */
  const pushed = (reach: "beside" | "line"): number[] => {
    screenShake.set(false);
    const { play } = open();
    const tiles = CROSS.map(([name, left, top, lying]) => `<span class="classicLineTile ${lying}" data-tile="${name}" data-at="10,10" style="left: ${left}px; top: ${top}px; font-size: 20px;"></span>`);
    document.getElementById("room")!.innerHTML = `<div class="classicPhone" data-at="960,540"><div class="classicLine">${tiles.join("")}</div></div>`;
    play({ moment: { power: 1, shake: "none", reach }, nth: 6, of: 6, from: null });
    vi.advanceTimersByTime(STRIKE_AT);
    const seen = watch(1500, () => OTHERS.map(moved));
    return OTHERS.map((_, nth) => seen.findIndex((now) => now[nth]! > 0.05));
  };

  it("goes from tile to tile where they touch, whenever they came", () => {
    const [right, double, ...arms] = pushed("line") as [number, number, ...number[]];
    expect(right).toBeGreaterThanOrEqual(0);
    expect(double).toBeGreaterThan(right);
    for (const arm of arms) expect(arm).toBeGreaterThan(double);
  });

  it("moves only the two tiles next to a double", () => {
    expect(pushed("beside").map((at) => at >= 0)).toEqual([true, true, false, false, false]);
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
