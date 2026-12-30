import type { DominoTile } from "@domino-poker/core";
import { CRYSTAL_BONUSES } from "@domino-poker/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { bonusSounds, dealSounds, openingSounds, playGate, toneOf } from "../../lib/audio/bonusSounds";
import { BONUS_SOUNDS, effectFiles, type EffectName } from "../../lib/audio/effectFiles";
import { LATE_MS, soundEffects } from "../../lib/audio/soundEffects";
import { browser, names, settled } from "./browserAudio";

/** What the bonuses of a team's crystal add to the sounds of the page: how each is played, how several of them stay bearable, and which a table needs. */

/** The bonuses the game does not draw yet; the tests draw them all. */
const stills = vi.hoisted(() => new Set<string>());
vi.mock("../../lib/store/shopArt", async (original) => ({ ...(await original<typeof import("../../lib/store/shopArt")>()), stillOf: (id: string) => (stills.has(id) ? "still.avif" : undefined) }));

const [FROST, HOLOGRAM, SLAM, LIVING, VICTORY] = ["reward.back.frozen-crest", "reward.emblem.crest-hologram", "reward.slam.crystal", "reward.mat.living-crystal", "reward.victory.crystal"] as const;

beforeEach(() => stills.clear());

describe("the page's sound effects, for a sound that belongs to a picture", () => {
  let page = browser();
  beforeEach(() => {
    page = browser();
    page.effects.openTable();
  });
  const only = () => {
    expect(page.plays()).toHaveLength(1);
    return page.plays()[0]!;
  };

  it("play it as it is, unless they are told otherwise", async () => {
    page.effects.play("grandEntrance");
    await settled();
    expect(only()).toEqual({ path: "/assets/sounds/bonus/grand-entrance.mp3", rate: 1, loud: 1, from: 7, fadesAt: Infinity, fadesFrom: null, until: Infinity });
  });

  it("play it faster, and so higher, and more softly", async () => {
    page.effects.play("livingCrystal", { rate: 1.4983, loud: 0.5 });
    await settled();
    expect(only()).toMatchObject({ rate: 1.4983, loud: 0.5, until: Infinity });
  });

  it("begin it later, to the moment it was asked for and not to the one its file came", async () => {
    page.effects.play("crystalVictory", { after: 1_180 });
    page.pass(200);
    await settled();
    expect(only().from).toBeCloseTo(7 + 1.18, 6);
  });

  it("begin it at once when its file has come after that moment, and never when that is long gone", async () => {
    page.effects.play("crystalVictory", { after: 300 });
    page.pass(300 + LATE_MS);
    await settled();
    expect(only().from).toBeCloseTo(7 + (300 + LATE_MS) / 1000, 6);
    page.effects.play("crystalVictory", { after: 300 });
    page.pass(301 + LATE_MS);
    await settled();
    expect(page.plays()).toHaveLength(1);
  });

  it("let it go out after so long, from the loudness it had", async () => {
    page.effects.play("slamStrike", { lasts: 1_330, fade: 400, loud: 0.5 });
    await settled();
    expect(only()).toMatchObject({ fadesFrom: 0.5 });
    expect([only().fadesAt, only().until].map((at) => at - 7)).toEqual([expect.closeTo(1.33, 6), expect.closeTo(1.73, 6)]);
    expect(names(page.softly)).toEqual(["slam-strike.mp3"]);
  });

  it("let it go out as its picture is gone, softly", async () => {
    const picture = new AbortController();
    page.effects.play("slamStrike", { signal: picture.signal, fade: 400 });
    await settled();
    page.pass(1_000);
    expect(only().until).toBe(Infinity);
    picture.abort();
    expect([only().fadesAt, only().until].map((at) => at - 7)).toEqual([expect.closeTo(1, 6), expect.closeTo(1.4, 6)]);
    expect(names(page.softly)).toEqual(["slam-strike.mp3"]);
  });

  it("do not make it louder again when its picture goes while it is going out by itself", async () => {
    const picture = new AbortController();
    page.effects.play("slamStrike", { signal: picture.signal, lasts: 1_000, fade: 400 });
    await settled();
    page.pass(1_200);
    picture.abort();
    expect([only().fadesAt, only().until].map((at) => at - 7)).toEqual([expect.closeTo(1, 6), expect.closeTo(1.4, 6)]);
  });

  it("never begin it once its picture is gone, also when it was to begin in a moment", async () => {
    const picture = new AbortController();
    page.effects.play("crystalVictory", { after: 1_180, signal: picture.signal, fade: 400 });
    await settled();
    page.pass(1_100);
    picture.abort();
    expect(only().until).toBeLessThan(only().from);
    page.effects.play("crystalVictory", { signal: picture.signal });
    await settled();
    expect(page.plays()).toHaveLength(1);
  });

  it("stay silent, and throw nothing, for a file that does not come", async () => {
    page.missing.add("/assets/sounds/bonus/slam-strike.mp3");
    page.effects.play("slamStrike");
    await settled();
    expect(page.started).toEqual([]);
  });
});

describe("the ceiling for the sounds of the bonuses", () => {
  let page = browser();
  let leave = (): void => undefined;
  beforeEach(() => {
    page = browser();
    leave = page.effects.openTable();
  });
  /** How loud each of these is, one after another, each so long after the one before. */
  async function loudnesses(sounds: readonly EffectName[], gapMs: number): Promise<number[]> {
    for (const name of sounds) {
      page.effects.play(name);
      await settled();
      page.pass(gapMs);
    }
    return page.plays().map(({ loud }) => loud);
  }

  it("plays the second within six seconds at half its loudness, and the third at a third", async () => {
    expect(await loudnesses(["slamStrike", "slamStrike", "slamStrike"], 1_500)).toEqual([1, 0.5, 1 / 3]);
  });

  it.each([[5_999, [1, 0.5, 0.5]], [6_000, [1, 1, 1]]] as const)("forgets the one before once six seconds are past: %i ms apart", async (gapMs, loud) => {
    expect(await loudnesses(["slamStrike", "slamStrike", "slamStrike"], gapMs)).toEqual(loud);
  });

  it("counts each sound by itself: two bonuses at once are a chord", async () => {
    expect(await loudnesses(["frozenCrest", "crestHologram", "slamBreath", "slamStrike", "livingCrystal", "crystalVictoryFrost", "crystalVictory", "crystalEye"], 10)).toEqual(Array.from({ length: 8 }, () => 1));
  });

  it("leaves the glass of a tile as it is, 10 dB under its knock: four who wear Living Crystal would not hear the fourth", async () => {
    expect(await loudnesses(["livingCrystal", "livingCrystal", "livingCrystal", "livingCrystal"], 900)).toEqual([1, 1, 1, 1]);
  });

  it("holds for no other sound of the game", async () => {
    expect(await loudnesses(["tilePlaced", "tilePlaced", "tilePlaced", "trickComplete", "trickComplete"], 300)).toEqual([1, 1, 1, 1, 1]);
  });

  it("does not count what nobody heard: with the sound off, or with its picture gone before it began", async () => {
    page.effects.configure({ muted: true, volume: 0.7, pack: undefined });
    page.effects.play("slamStrike");
    page.effects.configure({ muted: false, volume: 0.7, pack: undefined });
    const picture = new AbortController();
    page.effects.play("slamStrike", { signal: picture.signal });
    picture.abort();
    expect(await loudnesses(["slamStrike"], 0)).toEqual([1]);
  });

  it("is that of a table: in the store each showing is heard as it is", async () => {
    leave();
    expect(await loudnesses(["slamStrike", "slamStrike"], 1_000)).toEqual([1, 1]);
  });

  it("leaves the gates out: the player's own, which opens last, is heard in full, and each of the others at half", async () => {
    vi.spyOn(soundEffects, "play").mockImplementation((name, how) => page.effects.play(name, how));
    const gates = new AbortController();
    for (const isOwn of [false, false, false, true]) {
      playGate(isOwn, gates.signal);
      await settled();
      page.pass(1_300);
    }
    expect(page.plays().map(({ path, loud }) => [names([path])[0], loud])).toEqual([0.5, 0.5, 0.5, 1].map((loud) => ["grand-entrance.mp3", loud]));
    gates.abort();
    expect(page.stopped, "a turn begins, and the gates are gone").toHaveLength(4);
    vi.restoreAllMocks();
  });
});

describe("the standard sound of a win", () => {
  const LOUD = "/assets/sounds/round_win.mp3";
  async function win(pack: string | undefined, missing?: string) {
    const page = browser();
    if (missing !== undefined) page.missing.add(missing);
    page.effects.configure({ muted: false, volume: 0.7, pack });
    for (const name of ["roundWin", "matchWin"] as const) page.effects.play(name);
    await settled();
    return page.plays().map(({ path, loud }) => [path, loud]);
  }

  it("is played as loud as those of the packs, for its file is 12 dB louder", async () => {
    expect(await win(undefined)).toEqual([[LOUD, 0.26], [LOUD, 0.26]]);
  });

  it("leaves the packs as they are, and is the softer one also where it stands in for a file that did not come", async () => {
    const wood = (file: string) => `/assets/shop/sound/wood/${file}.mp3`;
    expect(await win("sound.wood")).toEqual([[wood("round_win"), 1], [wood("match_win"), 1]]);
    expect(await win("sound.wood", wood("match_win"))).toContainEqual([LOUD, 0.26]);
  });
});

describe("the sounds a table needs", () => {
  it("are those of the bonuses worn at it, each bonus with its own files", () => {
    expect(bonusSounds([])).toEqual([]);
    expect(bonusSounds(["slam.lightning", "back.crimson-deco", "victory.fireworks"])).toEqual([]);
    expect(bonusSounds([SLAM, "slam.lightning", FROST, SLAM])).toEqual(["frozenCrest", "slamBreath", "slamStrike"]);
    expect(bonusSounds([VICTORY])).toEqual(["crystalVictoryFrost", "crystalVictory"]);
  });

  it("are none for a bonus the game does not draw yet", () => {
    stills.add(SLAM);
    expect(bonusSounds([SLAM, FROST])).toEqual(["frozenCrest"]);
  });

  it("belong to bonuses that there are; the nameplate, the frame and the Cave have none", () => {
    const silent = CRYSTAL_BONUSES.filter(({ id }) => !(id in BONUS_SOUNDS)).map(({ name }) => name);
    expect(silent).toEqual(["Crystal Nameplate", "Living Frame", "Crystal Cave"]);
    expect(Object.keys(BONUS_SOUNDS)).toHaveLength(CRYSTAL_BONUSES.length - silent.length);
    const files = effectFiles(undefined);
    const paths = Object.values(BONUS_SOUNDS).flat().flatMap((name) => files[name]);
    expect(new Set(paths).size).toBe(9);
  });
});

describe("what the bonuses add to a deal", () => {
  it("is one frost, however many wear it", () => {
    expect(dealSounds([undefined, { back: FROST }, { back: "back.crimson-deco" }, { back: FROST }])).toEqual(["frozenCrest"]);
    expect(dealSounds([undefined, { slam: SLAM }, { medallion: HOLOGRAM }])).toEqual([]);
  });

  it("is the hologram where the table shows one, as that opens", () => {
    expect(openingSounds(HOLOGRAM)).toEqual(["crestHologram"]);
    expect([openingSounds(undefined), openingSounds("emblem.owl")], "a table with another emblem").toEqual([[], []]);
  });

  it("is nothing for bonuses the game does not draw yet", () => {
    for (const id of [FROST, HOLOGRAM]) stills.add(id);
    expect([dealSounds([{ back: FROST }]), openingSounds(HOLOGRAM)]).toEqual([[], []]);
  });
});

describe("the glass of a tile of Living Crystal", () => {
  const tile = (side1: number, side2: number): DominoTile => ({ side1, side2 }) as DominoTile;

  it("has another tone for each tile of a suit, whichever way round it lies", () => {
    for (let suit = 0; suit <= 6; suit += 1) expect(new Set([0, 1, 2, 3, 4, 5, 6].map((other) => toneOf(tile(suit, other), LIVING))).size).toBe(7);
    expect(toneOf(tile(2, 5), LIVING)).toBe(toneOf(tile(5, 2), LIVING));
    expect([toneOf(tile(0, 0), LIVING), toneOf(tile(1, 2), LIVING), toneOf(tile(6, 0), LIVING)]).toEqual([0.6674, 1, 2]);
  });

  it("is not there for any other tile, and not before the game draws the material", () => {
    expect([toneOf(tile(1, 2), undefined), toneOf(tile(1, 2), "mat.forged-gold")]).toEqual([undefined, undefined]);
    stills.add(LIVING);
    expect(toneOf(tile(1, 2), LIVING)).toBeUndefined();
  });
});
