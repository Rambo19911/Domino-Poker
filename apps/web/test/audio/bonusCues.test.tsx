// @vitest-environment happy-dom
import type { PublicLoadout } from "@domino-poker/shared";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { soundEffects } from "../../lib/audio/soundEffects";
import type { TableMoment } from "../../lib/audio/tableMoment";
import { useCueSounds } from "../../lib/audio/useTableSounds";
import { onOpening } from "../../lib/slam/dealt";
import { LIVING_PICTURES } from "../../lib/store/shopArt";
import type { SlamCue } from "../../lib/slam/player";
import { setUniformTiles } from "../../lib/uniformTiles";
import { wantMotion } from "../slam/table";

/** What a table sounds as its effects tell it of what happens, with the bonuses its players wear, and what it loads for them. */

vi.mock("../../lib/store/shopArt", async (original) => ({ ...(await original<typeof import("../../lib/store/shopArt")>()), stillOf: () => undefined }));

const FROST: PublicLoadout = { back: "reward.back.frozen-crest" };
const HOLOGRAM = "reward.emblem.crest-hologram";
const dealt: TableMoment = { round: 1, tiles: 0, tricks: 0, over: null, countdown: null, fromStart: true };
const WAITING: TableMoment = { ...dealt, round: 0 };

let heard: string[] = [];
let loaded: string[] = [];

/** `looks`: what the four wear; `emblem`: the item in the middle of the table. */
function table(looks: readonly (PublicLoadout | undefined)[] = [], { emblem, moment = dealt }: { readonly emblem?: string; readonly moment?: TableMoment | null } = {}) {
  const audio = { play: (sound: string) => void heard.push(sound) };
  const view = renderHook((shown: { readonly moment: TableMoment | null; readonly looks: typeof looks }) => useCueSounds(audio, shown.moment, shown.looks, emblem), { initialProps: { moment, looks } });
  return {
    show: (moment: TableMoment | null, now = looks) => view.rerender({ moment, looks: now }),
    hear: (cue: SlamCue["cue"], more: Partial<SlamCue> = {}) => view.result.current({ do: "cue", cue, heard: true, ...more }),
    /** What was heard since the last look. */
    since: () => heard.splice(0)
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  wantMotion(true);
  [heard, loaded] = [[], []];
  vi.spyOn(soundEffects, "openTable").mockReturnValue(() => undefined);
  vi.spyOn(soundEffects, "loadSound").mockImplementation((name) => void loaded.push(name));
  vi.spyOn(soundEffects, "play").mockImplementation((name, how) => void heard.push(how?.rate === undefined ? name : `${name} x${how.rate}`));
});

afterEach(() => {
  cleanup();
  setUniformTiles(false);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a table where nobody wears a bonus", () => {
  it("loads nothing for them, and sounds as ever", () => {
    const { hear, since, show } = table([{ back: "back.crimson-deco", slam: "slam.lightning", victory: "victory.fireworks", material: "mat.forged-gold", crest: { code: "x", setting: 0 } }, undefined], { emblem: "emblem.imperial-phoenix" });
    hear("deal");
    show({ ...dealt, tiles: 1 });
    hear("landed");
    hear("trickEnd");
    vi.advanceTimersByTime(5_000);
    hear("roundEnd");
    vi.advanceTimersByTime(5_000);
    hear("win");
    vi.advanceTimersByTime(5_000);
    expect([loaded, since()]).toEqual([[], ["deal", "tilePlaced", "trickComplete", "roundWin", "matchWin"]]);
  });
});

describe("the sounds of the bonuses worn at a table", () => {
  it("are loaded with it, those of all its players and once for all of them", () => {
    const { show } = table([FROST, undefined, { ...FROST, slam: "reward.slam.crystal" }]);
    expect(loaded).toEqual(["frozenCrest", "slamBreath", "slamStrike"]);
    show({ ...dealt, tiles: 1 });
    expect(loaded, "not again with each picture").toHaveLength(3);
  });

  it("are loaded for one who sits down later, or puts a bonus on meanwhile", () => {
    const { show } = table([undefined, undefined]);
    expect(loaded).toEqual([]);
    show(dealt, [undefined, { entrance: "reward.entrance.grand" }]);
    expect(loaded).toEqual(["grandEntrance"]);
  });

  it("bring the light of the tiles with them where somebody has Living Crystal, before the first of them is played", () => {
    const asked: string[] = [];
    vi.stubGlobal("Image", class { set src(address: string) { asked.push(address); } decode = async () => undefined; });
    const { show } = table([{ material: "mat.crystal" }, undefined]);
    expect(asked).toEqual([]);
    show(dealt, [{ material: "mat.crystal" }, { material: "reward.mat.living-crystal" }]);
    expect([asked, loaded]).toEqual([Object.values(LIVING_PICTURES), ["livingCrystal"]]);
  });
});

describe("a deal", () => {
  it("has frost over it, once however many wear it, in every round", () => {
    const { hear, since, show } = table([FROST, undefined, FROST, FROST]);
    hear("deal");
    expect(since()).toEqual(["deal", "frozenCrest"]);
    show({ ...dealt, round: 2 });
    hear("deal");
    expect(since()).toEqual(["deal", "frozenCrest"]);
  });

  it("is silent where it was missed, and has no frost for who wants less motion", () => {
    const { hear, since } = table([FROST], { emblem: HOLOGRAM });
    hear("deal", { heard: false });
    expect(since()).toEqual([]);
    wantMotion(false);
    hear("deal");
    expect(since()).toEqual(["deal"]);
  });
});

describe("the hologram in the middle of a table", () => {
  it("is heard as the table opens, and never after that", () => {
    const { hear, since, show } = table([{ medallion: HOLOGRAM }], { emblem: HOLOGRAM });
    hear("deal");
    expect(since()).toEqual(["deal", "crestHologram"]);
    show({ ...dealt, tiles: 1 });
    show(dealt);
    hear("deal");
    show({ ...dealt, round: 2 });
    hear("deal");
    expect(since(), "another match after one of a single round, and its next round").toEqual(["deal", "deal"]);
  });

  it.each([["with the deal", dealt], ["as the window over the table goes", { ...dealt, isCovered: true }]])("is told to build itself in the moment in which it is heard, once (%s)", (_, moment) => {
    const { hear, since, show } = table([], { emblem: HOLOGRAM, moment });
    const stop = onOpening(() => void heard.push("built"));
    hear("deal");
    show(dealt);
    show({ ...dealt, round: 2 });
    hear("deal");
    expect(since()).toEqual(["deal", "built", "crestHologram", "deal"]);
    stop();
  });

  it("is heard with the first deal at a table that waited for its players", () => {
    const { hear, since, show } = table([], { emblem: HOLOGRAM, moment: null });
    show(WAITING);
    show(dealt);
    hear("deal");
    expect(since()).toEqual(["deal", "crestHologram"]);
  });

  it("waits where a window that counts to the start lies over the table, and is heard once that is gone", () => {
    const covered = { ...dealt, isCovered: true };
    const { hear, since, show } = table([FROST], { emblem: HOLOGRAM, moment: covered });
    hear("deal");
    expect(since()).toEqual(["deal", "frozenCrest"]);
    show(covered);
    expect(since()).toEqual([]);
    show(dealt);
    expect(since()).toEqual(["crestHologram"]);
    show(dealt);
    show(covered);
    show(dealt);
    expect(since()).toEqual([]);
  });

  it("is not heard after a deal under that window that was missed, nor behind another tab", () => {
    const covered = { ...dealt, isCovered: true };
    const missed = table([], { emblem: HOLOGRAM, moment: covered });
    missed.hear("deal", { heard: false });
    missed.show(dealt);
    expect(missed.since()).toEqual([]);
    const behind = table([], { emblem: HOLOGRAM, moment: covered });
    behind.hear("deal");
    vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    behind.show(dealt);
    expect(behind.since()).toEqual(["deal"]);
  });

  it.each([[{ ...dealt, tiles: 3, fromStart: false }], [{ ...dealt, round: 4, fromStart: false }]])("is not heard by who comes in the middle of a match", (moment) => {
    const { hear, since, show } = table([], { emblem: HOLOGRAM, moment });
    show({ ...dealt, round: moment.round + 1 });
    hear("deal");
    expect(since()).toEqual(["deal"]);
  });

  it("is not heard where a guest of the table wears it and the table shows another emblem", () => {
    const { hear, since } = table([undefined, { medallion: HOLOGRAM }]);
    hear("deal");
    expect(since()).toEqual(["deal"]);
  });
});

describe("a tile that lands", () => {
  it("of Living Crystal has a glass over its knock", () => {
    const { hear, since } = table();
    hear("landed", { tone: 1.4983 });
    expect(since()).toEqual(["tilePlaced", "livingCrystal x1.4983"]);
  });

  it("has no glass where it was missed, for who wants less motion, and for who sees all tiles the same", () => {
    const { hear, since } = table();
    hear("landed", { tone: 1, heard: false });
    expect(since()).toEqual([]);
    wantMotion(false);
    hear("landed", { tone: 1 });
    wantMotion(true);
    act(() => setUniformTiles(true));
    hear("landed", { tone: 1 });
    expect(since()).toEqual(["tilePlaced", "tilePlaced"]);
  });

  it("under a slam with a sound of its own does not knock, and what follows keeps its time", () => {
    const { hear, since, show } = table([], { moment: { ...dealt, points: 0 } });
    show({ ...dealt, tiles: 1, points: 25 });
    hear("landed", { own: true });
    hear("trickEnd");
    expect(since()).toEqual([]);
    vi.advanceTimersByTime(120);
    expect(since(), "the points of the tile").toEqual(["fivesScore3"]);
    vi.advanceTimersByTime(349);
    expect(since()).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(since()).toEqual(["trickComplete"]);
  });
});

describe("the winner of a match", () => {
  it("has the table's sound, and not where the victory has its own", () => {
    const { hear, since } = table();
    hear("win");
    expect(since()).toEqual(["matchWin"]);
    vi.advanceTimersByTime(5_000);
    hear("win", { own: true });
    vi.advanceTimersByTime(5_000);
    expect(since()).toEqual([]);
  });
});
