import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { STORE_CATALOG } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { effectFiles, type EffectName } from "../../lib/audio/effectFiles";
import { LATE_MS, SoundEffects } from "../../lib/audio/soundEffects";
import { playSample } from "../../lib/audio/packSample";
import { SoundQueue } from "../../lib/audio/soundQueue";
import { browserAudio } from "./browserAudio";

const TABLE: readonly EffectName[] = ["deal", "tilePlaced", "trickComplete", "roundWin", "matchWin"];
const OTHERS: readonly EffectName[] = ["bidClick", "uiClick", "coinClaim"];
const PYRAMID: readonly EffectName[] = ["pyramidPick", "pyramidAlone", "pyramidUndo", "pyramidStuck"];
const DAILY: readonly EffectName[] = ["wheelTick", "wheelPrize", "wheelRing", "fruitPick", "treeGrow"];
const FIVES: readonly EffectName[] = ["fivesScore1", "fivesScore2", "fivesScore3"];
const PARCEL: readonly EffectName[] = ["parcelCharge", "parcelSmall", "parcelClub", "parcelCasket", "parcelEgg"];
const TEAM: readonly EffectName[] = ["teamFounded"];
const CRYSTAL: readonly EffectName[] = ["crystal1", "crystal5", "crystal10", "crystal11", "crystal12", "crystal15", "crystal20", "crystal21", "crystal22"];
const PYRAMID_FILES = ["pyramid_alone.mp3", "pyramid_pick.mp3", "pyramid_stuck.mp3", "pyramid_undo.mp3"];
const wood = "sound.wood";
const PACKS = STORE_CATALOG.filter((item) => item.kind === "sound_pack").map((item) => item.id);

describe("the file of each sound", () => {
  it("is the standard one without a pack, with an unknown one, and with an item that is not a pack", () => {
    const standard = effectFiles(undefined);
    expect(Object.fromEntries(TABLE.map((name) => [name, standard[name]]))).toEqual({
      deal: ["/assets/shop/sound/default/domino_deal.mp3"],
      tilePlaced: ["/assets/sounds/tile_placed.mp3"],
      trickComplete: ["/assets/sounds/trick_complete.mp3"],
      roundWin: ["/assets/sounds/round_win.mp3"],
      matchWin: ["/assets/sounds/round_win.mp3"]
    });
    for (const other of ["sound.gong", "theme.rain", "sound.", "../wood"]) expect(effectFiles(other)).toEqual(standard);
  });

  it("is the pack's for the table's five sounds, and no other", () => {
    const files = effectFiles(wood);
    expect(files.tilePlaced).toEqual([1, 2, 3].map((n) => `/assets/shop/sound/wood/tile_placed-${n}.mp3`));
    expect(files.matchWin).toEqual(["/assets/shop/sound/wood/match_win.mp3"]);
    for (const name of [...OTHERS, ...PYRAMID, ...DAILY, ...FIVES, ...TEAM, ...CRYSTAL]) expect(files[name]).toEqual(effectFiles(undefined)[name]);
  });

  it("is there for every pack in the store", () => {
    expect(PACKS).toHaveLength(4);
    const paths = [undefined, ...PACKS].flatMap((pack) => Object.values(effectFiles(pack)).flat());
    expect(paths.filter((path) => !existsSync(fileURLToPath(new URL(`../../public${path}`, import.meta.url))))).toEqual([]);
  });
});

/** The page's sounds in a browser whose files are only their paths. */
function browser() {
  const { context, ...audio } = browserAudio();
  const asked: string[] = [];
  const missing = new Set<string>();
  const clock = { now: 0 };
  const openContext = vi.fn(() => context);
  const effects = new SoundEffects({
    openContext,
    fetchFile: async (path) => {
      asked.push(path);
      if (missing.has(path)) throw new Error(`no ${path}`);
      return path as unknown as ArrayBuffer;
    },
    now: () => clock.now
  });
  effects.configure({ muted: false, volume: 0.7, pack: undefined });
  return { ...audio, effects, asked, missing, clock, openContext };
}

/** Everything already on its way has come. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
const names = (paths: readonly string[]) => paths.map((path) => path.split("/").at(-1));

describe("the page's sound effects", () => {
  let page = browser();
  beforeEach(() => {
    page = browser();
  });
  const wear = (pack: string | undefined) => page.effects.configure({ muted: false, volume: 0.7, pack });

  it("asks for the table's sounds only at a table, and only for the pack chosen", async () => {
    wear(wood);
    page.effects.loadCommon();
    await settled();
    expect(page.asked.sort()).toEqual(OTHERS.flatMap((name) => effectFiles(undefined)[name]).sort());
    page.asked.length = 0;
    page.effects.openTable();
    await settled();
    expect(page.asked.sort()).toEqual(TABLE.flatMap((name) => effectFiles(wood)[name]).sort());
  });

  it("asks for a place's sounds only when the place opens, and once", async () => {
    page.effects.loadCommon();
    await settled();
    expect(names(page.asked).filter((file) => file?.startsWith("pyramid"))).toEqual([]);
    page.asked.length = 0;
    page.effects.loadPlace("pyramid");
    await settled();
    expect(names(page.asked).sort()).toEqual(PYRAMID_FILES);
    page.effects.loadPlace("pyramid");
    await settled();
    expect(page.asked).toHaveLength(4);
  });

  it("asks for the sounds of the wheel and the tree when the daily rewards open, and plays each from its own file", async () => {
    const files = ["wheel_tick.mp3", "wheel_prize.mp3", "wheel_ring.mp3", "fruit_pick.mp3", "tree_grow.mp3"];
    page.effects.loadPlace("daily");
    await settled();
    expect(names(page.asked)).toEqual(files);
    for (const name of DAILY) page.effects.play(name);
    await settled();
    expect(names(page.started)).toEqual(files);
  });

  it("asks for the points' sounds at an All Fives table, and plays each from its own file", async () => {
    const files = ["fives_score_1.mp3", "fives_score_2.mp3", "fives_score_3.mp3"];
    page.effects.loadPlace("fives");
    await settled();
    expect(names(page.asked)).toEqual(files);
    for (const name of FIVES) page.effects.play(name);
    await settled();
    expect(names(page.started)).toEqual(files);
  });

  it("asks for the sounds of a wrapped reward where one waits, and plays each from its own file", async () => {
    const files = ["parcel_charge.mp3", "parcel_small.mp3", "parcel_club.mp3", "parcel_casket.mp3", "parcel_egg.mp3"];
    page.effects.loadPlace("parcel");
    await settled();
    expect(names(page.asked)).toEqual(files);
    for (const name of PARCEL) page.effects.play(name);
    await settled();
    expect(names(page.started)).toEqual(files);
  });

  it("asks for the sound of a founding on the page of a new team, and cuts it off softly when the scene is skipped", async () => {
    page.effects.loadPlace("team");
    await settled();
    expect(names(page.asked)).toEqual(["team_founded.mp3"]);
    const scene = new AbortController();
    page.effects.voice(undefined, scene.signal).play("teamFounded");
    await settled();
    expect([names(page.started), page.stopped]).toEqual([["team_founded.mp3"], []]);
    scene.abort();
    expect([names(page.stopped), names(page.softly)], "without a click").toEqual([["team_founded.mp3"], ["team_founded.mp3"]]);
  });

  it("asks for the sound of one level of a crystal alone, and again for one that did not come; each has its own file", async () => {
    const tenth = "/assets/sounds/crystal_level_10.mp3";
    page.missing.add(tenth);
    page.effects.loadSound("crystal10");
    await settled();
    page.missing.clear();
    page.effects.loadSound("crystal10");
    page.effects.loadSound("crystal10");
    await settled();
    expect(page.asked).toEqual([tenth, tenth]);
    for (const name of CRYSTAL) page.effects.play(name);
    await settled();
    expect(names(page.started).sort()).toEqual([1, 5, 10, 11, 12, 15, 20, 21, 22].map((level) => `crystal_level_${level}.mp3`).sort());
  });

  it("asks again when the place opens the next time for a file that did not come", async () => {
    const pick = "/assets/sounds/pyramid_pick.mp3";
    page.missing.add(pick);
    page.effects.loadPlace("pyramid");
    await settled();
    page.missing.clear();
    page.asked.length = 0;
    page.effects.loadPlace("pyramid");
    await settled();
    expect(page.asked).toEqual([pick]);
  });

  it("plays each of a place's sounds from its own file, with any pack", async () => {
    wear(wood);
    page.effects.loadPlace("pyramid");
    for (const name of PYRAMID) page.effects.play(name);
    await settled();
    expect(names(page.started)).toEqual(["pyramid_pick.mp3", "pyramid_alone.mp3", "pyramid_undo.mp3", "pyramid_stuck.mp3"]);
  });

  it.each(PACKS)("sounds with %s on a table alone: what is heard elsewhere stays", async (pack) => {
    wear(pack);
    for (const name of [...TABLE, ...OTHERS]) page.effects.play(name);
    await settled();
    const [table, others] = [page.started.slice(0, TABLE.length), page.started.slice(TABLE.length)];
    const folder = `/assets/shop/sound/${pack.slice("sound.".length)}/`;
    expect(table).toEqual(["domino_deal", "tile_placed-1", "trick_complete", "round_win", "match_win"].map((file) => `${folder}${file}.mp3`));
    expect(others).toEqual(OTHERS.map((name) => effectFiles(undefined)[name][0]));
  });

  it("plays the three tiles of a pack by turns", async () => {
    wear(wood);
    for (let tile = 0; tile < 4; tile += 1) {
      page.effects.play("tilePlaced");
      await settled();
    }
    expect(names(page.started)).toEqual(["tile_placed-1.mp3", "tile_placed-2.mp3", "tile_placed-3.mp3", "tile_placed-1.mp3"]);
  });

  it("starts the sounds of one moment in the order they were asked for", async () => {
    page.effects.openTable();
    await settled();
    for (const name of ["tilePlaced", "trickComplete", "roundWin"] as const) page.effects.play(name);
    await settled();
    expect(names(page.started)).toEqual(["tile_placed.mp3", "trick_complete.mp3", "round_win.mp3"]);
  });

  it("changes the pack at once, at the table too, and loads the new one there", async () => {
    page.effects.openTable();
    await settled();
    page.asked.length = 0;
    wear(wood);
    await settled();
    expect(page.asked).toHaveLength(7);
    page.effects.play("trickComplete");
    await settled();
    expect(page.started).toEqual(["/assets/shop/sound/wood/trick_complete.mp3"]);
  });

  it("does not load a pack put on away from a table", async () => {
    const leave = page.effects.openTable();
    leave();
    await settled();
    page.asked.length = 0;
    wear(wood);
    await settled();
    expect(page.asked).toEqual([]);
  });

  it("plays the standard sound when the pack's file does not come", async () => {
    page.missing.add("/assets/shop/sound/wood/domino_deal.mp3");
    wear(wood);
    page.effects.play("deal");
    await settled();
    expect(page.started).toEqual(["/assets/shop/sound/default/domino_deal.mp3"]);
  });

  it("asks again at the next table for a file that did not come", async () => {
    const deal = "/assets/shop/sound/default/domino_deal.mp3";
    page.missing.add(deal);
    const leave = page.effects.openTable();
    await settled();
    leave();
    page.missing.clear();
    page.effects.openTable();
    page.effects.play("deal");
    await settled();
    expect(page.started).toEqual([deal]);
  });

  it("starts nothing while muted, and what is missed then never sounds later", async () => {
    page.effects.configure({ muted: true, volume: 0.7, pack: undefined });
    page.effects.play("tilePlaced");
    await settled();
    wear(undefined);
    await settled();
    expect(page.started).toEqual([]);
  });

  it("does not start the later sounds of a step once muted", async () => {
    vi.useFakeTimers();
    try {
      new SoundQueue().add(["tilePlaced", "trickComplete", "roundWin"], (sound) => page.effects.play(sound));
      await vi.advanceTimersByTimeAsync(100);
      page.effects.configure({ muted: true, volume: 0.7, pack: undefined });
      await vi.advanceTimersByTimeAsync(5_000);
      expect(names(page.started)).toEqual(["tile_placed.mp3"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("turns a sound that already sounds down, off and on again with the settings", async () => {
    page.effects.play("roundWin");
    await settled();
    expect(page.gain.gain.value).toBe(0.7);
    page.effects.configure({ muted: false, volume: 0.2, pack: undefined });
    expect(page.gain.gain.value).toBe(0.2);
    page.effects.configure({ muted: true, volume: 0.2, pack: undefined });
    expect(page.gain.gain.value).toBe(0);
  });

  it("wakes the browser's audio at a touch, once for every sound", () => {
    const target = new EventTarget();
    const stop = page.effects.unlockOnTouch(target);
    page.state.audio = "suspended";
    target.dispatchEvent(new Event("touchend"));
    expect(page.openContext).toHaveBeenCalledTimes(1);
    expect(page.resume).toHaveBeenCalledTimes(1);
    page.state.audio = "running";
    target.dispatchEvent(new Event("pointerup"));
    expect(page.resume).toHaveBeenCalledTimes(1);
    stop();
    page.state.audio = "suspended";
    target.dispatchEvent(new Event("touchend"));
    expect(page.resume).toHaveBeenCalledTimes(1);
    expect(page.openContext).toHaveBeenCalledTimes(1);
  });

  it("drops a sound the browser held back until its moment was gone", async () => {
    let letGo = (): void => undefined;
    page.resume.mockImplementation(() => new Promise<undefined>((resolve) => (letGo = () => resolve(undefined))));
    page.state.audio = "suspended";
    page.effects.play("tilePlaced");
    await settled();
    page.clock.now = LATE_MS + 1;
    letGo();
    await settled();
    expect(page.started).toEqual([]);
  });

  it("stays silent, and asks for nothing, where the browser has no such audio", async () => {
    const fetchFile = vi.fn(async () => new ArrayBuffer(0));
    const effects = new SoundEffects({ openContext: null, fetchFile, now: () => 0 });
    effects.configure({ muted: false, volume: 1, pack: undefined });
    effects.loadCommon();
    effects.openTable();
    effects.play("deal");
    await settled();
    expect(fetchFile).not.toHaveBeenCalled();
  });
});

describe("the sample of a pack", () => {
  let page = browser();
  let sample = new AbortController();
  beforeEach(() => {
    page = browser();
    sample = new AbortController();
    vi.useFakeTimers();
  });
  afterEach(() => void vi.useRealTimers());

  const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
  const begin = (pack: string | undefined) => {
    sample = new AbortController();
    void playSample(page.effects, pack, sample.signal);
  };
  const marble = (...files: readonly string[]) => files.map((file) => `/assets/shop/sound/marble/${file}.mp3`);
  const WHOLE = marble("domino_deal", "tile_placed-1", "tile_placed-2", "trick_complete");

  it("is a deal, two different tiles and a trick in about two seconds, and the pack worn stays", async () => {
    page.effects.configure({ muted: false, volume: 0.7, pack: wood });
    begin("sound.marble");
    await wait(0);
    expect(page.started).toEqual(WHOLE.slice(0, 1));
    await wait(1_300);
    expect(page.started).toEqual(WHOLE.slice(0, 2));
    await wait(700);
    expect(page.started).toEqual(WHOLE);
    await wait(5_000);
    expect(page.started).toEqual(WHOLE);
    page.effects.play("tilePlaced");
    await wait(0);
    expect(page.started.at(-1)).toBe("/assets/shop/sound/wood/tile_placed-1.mp3");
  });

  it("keeps the table's distance from a tile to the trick it ends", async () => {
    const heard: [string, number][] = [];
    const push = page.started.push.bind(page.started);
    page.started.push = (path) => (heard.push([path, performance.now()]), push(path));
    begin("sound.marble");
    await wait(3_000);
    const [, , tile, trick] = heard.map(([, at]) => at);
    expect(trick! - tile!).toBe(350);
  });

  it("asks for no files but its own, and only once", async () => {
    begin("sound.marble");
    await wait(3_000);
    begin("sound.marble");
    await wait(3_000);
    expect(page.asked.sort()).toEqual((["deal", "tilePlaced", "trickComplete"] as const).flatMap((name) => effectFiles("sound.marble")[name]).sort());
  });

  it("has the standard sounds without a pack", async () => {
    begin(undefined);
    await wait(3_000);
    expect(names(page.started)).toEqual(["domino_deal.mp3", "tile_placed.mp3", "tile_placed.mp3", "trick_complete.mp3"]);
  });

  it("is over at once when it is ended: what sounds is cut off, and the rest is not heard", async () => {
    begin("sound.marble");
    await wait(1_300);
    sample.abort();
    await wait(5_000);
    expect(page.started).toEqual(WHOLE.slice(0, 2));
    expect(page.stopped).toEqual(WHOLE.slice(0, 2));
  });

  it("does not begin when it is ended before its files have come", async () => {
    begin("sound.marble");
    sample.abort();
    await wait(5_000);
    expect(page.started).toEqual([]);
  });

  it("is silent while the sound is off", async () => {
    page.effects.configure({ muted: true, volume: 0.7, pack: undefined });
    begin("sound.marble");
    await wait(5_000);
    expect(page.started).toEqual([]);
  });

  it("never passes another pack's sound off as this one's, and asks again for a file that did not come", async () => {
    const [deal] = WHOLE;
    page.missing.add(deal!);
    begin("sound.marble");
    await wait(3_000);
    expect(page.started).toEqual(WHOLE.slice(1));
    page.started.length = 0;
    page.missing.clear();
    begin("sound.marble");
    await wait(3_000);
    expect(page.started).toEqual(WHOLE);
  });
});
