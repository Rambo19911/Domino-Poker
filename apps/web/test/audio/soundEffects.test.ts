import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { STORE_CATALOG } from "@domino-poker/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { effectFiles, type EffectName } from "../../lib/audio/effectFiles";
import { LATE_MS, SoundEffects } from "../../lib/audio/soundEffects";
import { SoundQueue } from "../../lib/audio/soundQueue";

const TABLE: readonly EffectName[] = ["deal", "tilePlaced", "trickComplete", "roundWin", "matchWin"];
const OTHERS: readonly EffectName[] = ["bidClick", "uiClick", "coinClaim"];
const wood = "sound.wood";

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
    for (const name of OTHERS) expect(files[name]).toEqual(effectFiles(undefined)[name]);
  });

  it("is there for every pack in the store", () => {
    const packs = STORE_CATALOG.filter((item) => item.kind === "sound_pack").map((item) => item.id);
    expect(packs).toHaveLength(4);
    const paths = [undefined, ...packs].flatMap((pack) => Object.values(effectFiles(pack)).flat());
    expect(paths.filter((path) => !existsSync(fileURLToPath(new URL(`../../public${path}`, import.meta.url))))).toEqual([]);
  });
});

/** A browser's audio that notes what was started; a sound's buffer is the path it came from. */
function browser() {
  const started: string[] = [];
  const asked: string[] = [];
  const missing = new Set<string>();
  const state = { now: 0, audio: "running" as AudioContextState, allowed: true };
  const gain = { gain: { value: -1 }, connect: (to: unknown) => to };
  const resume = vi.fn(async () => {
    if (state.allowed) state.audio = "running";
    else await new Promise(() => undefined);
  });
  const context = {
    get state() {
      return state.audio;
    },
    destination: {},
    resume,
    createGain: () => gain,
    decodeAudioData: async (data: unknown) => data,
    createBufferSource: () => {
      const source = { buffer: null as unknown, connect: () => gain, start: () => void started.push(String(source.buffer)) };
      return source;
    }
  };
  const openContext = vi.fn(() => context as unknown as AudioContext);
  const effects = new SoundEffects({
    openContext,
    fetchFile: async (path) => {
      asked.push(path);
      if (missing.has(path)) throw new Error(`no ${path}`);
      return path as unknown as ArrayBuffer;
    },
    now: () => state.now
  });
  effects.configure({ muted: false, volume: 0.7, pack: undefined });
  return { effects, started, asked, missing, state, gain, openContext, resume };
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
    page.state.now = LATE_MS + 1;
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
