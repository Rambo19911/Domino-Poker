import { getFullSet, isTrump, tileKey } from "@domino-poker/core";
import { describe, expect, it } from "vitest";

import {
  checkLoadout,
  cleanLoadout,
  CRYSTAL_BONUSES,
  CRYSTAL_LEVELS,
  crystalBonus,
  FRIENDS_CONFIG,
  getStoreItem,
  getWearable,
  league,
  loadoutPlace,
  NO_FACTS,
  ownedWithRewards,
  publicLoadoutSchema,
  REWARDS,
  SEASON_LOOKS,
  SEASON_SETS,
  STORE_CATALOG,
  titleName,
  trumpsSparkle,
  vaultString,
  type SeasonId
} from "../src/index.js";

const LORD = "reward.title.lord-of-doubles";
const MASTER = "reward.back.master-vault";

const TILES = getFullSet();
const engraved = (tiles: readonly (typeof TILES)[number][], ...levels: readonly number[]): string[] =>
  tiles.flatMap((tile) => levels.map((level) => `vault.${tileKey(tile)}.${level}`));
const DOUBLES = TILES.filter(({ side1, side2 }) => side1 === side2);
const TRUMPS = TILES.filter(isTrump);
const rewardsOf = (bought: readonly string[]): string[] => ownedWithRewards(bought).filter((id) => id.startsWith("reward."));

describe("what the vault's sets give", () => {
  it("is the title with the last double in gold, and not before, whichever double is the last", () => {
    const bought = engraved(DOUBLES, 1, 2);
    expect(rewardsOf(bought)).toEqual([LORD]);
    for (const last of DOUBLES) expect(rewardsOf(bought.filter((id) => id !== `vault.${tileKey(last)}.2`)), tileKey(last)).toEqual([]);
  });

  it("is the back with the last of the 28 in relic, and not before", () => {
    const bought = engraved(TILES, 1, 2, 3);
    expect(rewardsOf(bought)).toEqual([LORD, MASTER]);
    for (const last of TILES) expect(rewardsOf(bought.filter((id) => id !== `vault.${tileKey(last)}.3`)), tileKey(last)).toEqual([LORD]);
  });

  it("is added to what was bought, and once, however often it is asked", () => {
    const bought = ["theme.rain", ...engraved(DOUBLES, 1, 2)];
    const all = ownedWithRewards(bought);
    expect(all).toEqual([...bought, LORD]);
    expect(ownedWithRewards(all)).toEqual(all);
    expect(ownedWithRewards([])).toEqual([]);
  });

  it("leaves a reward it does not know where it is: a newer server may give more", () => {
    expect(ownedWithRewards(["reward.title.of-tomorrow"])).toEqual(["reward.title.of-tomorrow"]);
  });
});

describe("the sparkle of the trumps", () => {
  const vaultOf = (ids: readonly string[]): string | undefined => vaultString(ids);

  it("follows from the vault alone: all eight in relic", () => {
    const bought = engraved(TRUMPS, 1, 2, 3);
    expect(trumpsSparkle(vaultOf(bought))).toBe(true);
    for (const last of TRUMPS) expect(trumpsSparkle(vaultOf(bought.filter((id) => id !== `vault.${tileKey(last)}.3`))), tileKey(last)).toBe(false);
  });

  it.each([undefined, "", "333", "3".repeat(29), "2".repeat(28)])("is not there with %s", (vault) => {
    expect(trumpsSparkle(vault)).toBe(false);
  });
});

describe("the emblem of a patron", () => {
  const EMBLEM = "reward.emblem.club-patron";

  it("is earned by who supported a cup that was played, and by nothing that is bought", () => {
    expect(ownedWithRewards(["theme.rain"], { ...NO_FACTS, clubPatron: true })).toEqual(["theme.rain", EMBLEM]);
    expect(ownedWithRewards(STORE_CATALOG.map(({ id }) => id), { ...NO_FACTS, bossPoints: 1_000, friendsPlayed: 1_000 })).not.toContain(EMBLEM);
    expect(ownedWithRewards([])).toEqual([]);
  });

  it("is worn in the place of an emblem", () => {
    expect(getWearable(EMBLEM)).toMatchObject({ kind: "medallion", name: "Club Patron" });
  });
});

describe("what invited friends bring who play", () => {
  const TITLE = "reward.title.the-host";
  const FRAME = "reward.frame.open-house";
  const { title, frame } = FRIENDS_CONFIG.hostSteps;
  const at = (friendsPlayed: number): readonly string[] => ownedWithRewards([], { ...NO_FACTS, friendsPlayed });

  it("is a title with the third friend and a frame with the tenth, not one friend sooner, and both stay with more", () => {
    expect([title, frame]).toEqual([3, 10]);
    expect([0, 2, 3, 9, 10, 11, 1_000].map(at)).toEqual([[], [], [TITLE], [TITLE], [TITLE, FRAME], [TITLE, FRAME], [TITLE, FRAME]]);
  });

  it("is worn in the place of a title and of a frame, by its name", () => {
    expect([TITLE, FRAME].map(getWearable)).toMatchObject([{ kind: "title", name: "The Host" }, { kind: "avatar_frame", name: "Open House" }]);
    expect(checkLoadout({ title: TITLE, frame: FRAME }, at(10))).toEqual({ ok: true, loadout: { title: TITLE, frame: FRAME } });
    expect(checkLoadout({ title: TITLE, frame: FRAME }, at(9))).toEqual({ ok: false, error: "not_owned" });
  });
});

describe("what the top of the league gives", () => {
  const TITLE = "reward.title.grand-champion";
  const EMBLEM = "reward.emblem.domino-league";
  const at = (leagueBest: number): readonly string[] => ownedWithRewards([], { ...NO_FACTS, leagueBest });

  it("is a title and an emblem for who has been on the highest level, and nothing one level below it", () => {
    expect(league.LEAGUE_LEVELS.at(-1)!.tile).toBe("0-0");
    expect([0, 1, 9, 10].map(at)).toEqual([[], [], [], [TITLE, EMBLEM]]);
  });

  it("is brought by nothing that is bought or done elsewhere", () => {
    const all = ownedWithRewards(STORE_CATALOG.map(({ id }) => id), { ...NO_FACTS, bossPoints: 1_000, friendsPlayed: 1_000, clubPatron: true, teamLevel: 30 });
    expect([TITLE, EMBLEM].filter((id) => all.includes(id))).toEqual([]);
  });

  it("is worn in the places of a title and of an emblem, by who has it and by nobody else", () => {
    expect([TITLE, EMBLEM].map(getWearable)).toMatchObject([{ kind: "title", name: "Grand Champion" }, { kind: "medallion", name: "Domino League" }]);
    const look = { title: TITLE, medallion: EMBLEM };
    expect(checkLoadout(look, at(10))).toEqual({ ok: true, loadout: look });
    expect(checkLoadout(look, at(9))).toEqual({ ok: false, error: "not_owned" });
  });
});

describe("what puzzles bring that were answered right", () => {
  const TITLE = "reward.title.the-solver";
  const at = (puzzlesRight: number): readonly string[] => ownedWithRewards([], { ...NO_FACTS, puzzlesRight });

  it("is a title with the hundredth, not one sooner, and it stays with more", () => {
    expect([0, 99, 100, 101, 1_100].map(at)).toEqual([[], [], [TITLE], [TITLE], [TITLE]]);
  });

  it("is worn in the place of a title, by who has it and by nobody else", () => {
    expect(getWearable(TITLE)).toMatchObject({ kind: "title", name: "The Solver" });
    expect(checkLoadout({ title: TITLE }, at(100))).toEqual({ ok: true, loadout: { title: TITLE } });
    expect(checkLoadout({ title: TITLE }, at(99))).toEqual({ ok: false, error: "not_owned" });
  });
});

describe("the look of a season", () => {
  const SEASONS: readonly SeasonId[] = ["winter", "spring", "summer", "autumn"];
  const looksOf = (bought: readonly string[], ready?: readonly SeasonId[]): string[] =>
    ownedWithRewards(bought, NO_FACTS, ready).filter((id) => id.startsWith("reward.theme."));

  it.each(SEASONS)("is earned with the last good of the %s, whichever it is, and not before", (season) => {
    const four = SEASON_SETS[season];
    expect(looksOf(four, [season])).toEqual([`reward.theme.${season}`]);
    for (const last of four) expect(looksOf(four.filter((id) => id !== last), [season]), last).toEqual([]);
  });

  it("is not there before it is ready, also for who has all four", () => {
    const all = Object.values(SEASON_SETS).flat();
    expect(looksOf(all, [])).toEqual([]);
    expect(looksOf(all, ["spring", "summer"])).toEqual(["reward.theme.spring", "reward.theme.summer"]);
  });

  it("goes by the seasons that are released when nobody names others", () => {
    const all = Object.values(SEASON_SETS).flat();
    expect(looksOf(all)).toEqual(SEASON_LOOKS.map((season) => `reward.theme.${season}`));
  });

  it("of the winter is there for who has its four goods, however long ago they were bought", () => {
    expect(ownedWithRewards([...SEASON_SETS.winter])).toContain("reward.theme.winter");
    expect(ownedWithRewards(SEASON_SETS.winter.slice(1))).not.toContain("reward.theme.winter");
  });

  it("is known by its id and its name before it is ready", () => {
    expect(SEASONS.map((season) => getWearable(`reward.theme.${season}`))).toMatchObject([
      { kind: "theme", name: "Winter" },
      { kind: "theme", name: "Spring" },
      { kind: "theme", name: "Summer" },
      { kind: "theme", name: "Autumn" }
    ]);
  });

  it("takes nothing from the other rewards", () => {
    expect(ownedWithRewards(SEASON_SETS.winter, { ...NO_FACTS, clubPatron: true }, ["winter"])).toEqual([
      ...SEASON_SETS.winter,
      "reward.emblem.club-patron",
      "reward.theme.winter"
    ]);
  });
});

describe("what the crystal of a team opens", () => {
  const at = (teamLevel: number): readonly string[] => ownedWithRewards([], { ...NO_FACTS, teamLevel });

  it("is one thing with each level from 21 to 30, in the order they are named in", () => {
    expect(CRYSTAL_BONUSES.map(({ level, id, kind, name }) => [level, id, kind, name])).toEqual([
      [21, "reward.back.frozen-crest", "tile_back", "Frozen Crest"],
      [22, "reward.plate.crystal", "nameplate", "Crystal Nameplate"],
      [23, "reward.frame.living", "avatar_frame", "Living Frame"],
      [24, "reward.emblem.crest-hologram", "medallion", "Crest Hologram"],
      [25, "reward.slam.crystal", "slam_fx", "Crystal Slam"],
      [26, "reward.entrance.grand", "entrance", "Grand Entrance"],
      [27, "reward.mat.living-crystal", "tile_material", "Living Crystal"],
      [28, "reward.victory.crystal", "victory_fx", "Crystal Victory"],
      [29, "reward.theme.crystal-cave", "theme", "Crystal Cave"],
      [30, "reward.eye.crystal", "eye", "Crystal Eye"]
    ]);
    expect(CRYSTAL_BONUSES.at(-1)!.level).toBe(CRYSTAL_LEVELS.length);
  });

  it("belongs to who is in a team of that level: at 23 those of 21 to 23 and not that of 24, in no team none", () => {
    expect(at(23)).toEqual(["reward.back.frozen-crest", "reward.plate.crystal", "reward.frame.living"]);
    expect([0, 1, 20, 21, 29, 30].map((level) => at(level).length)).toEqual([0, 0, 0, 1, 9, 10]);
    expect(ownedWithRewards(STORE_CATALOG.map(({ id }) => id), { ...NO_FACTS, bossPoints: 1_000, friendsPlayed: 1_000, clubPatron: true }).filter((id) => crystalBonus(id) !== undefined)).toEqual([]);
  });

  it("is found by its id, and nothing else is", () => {
    for (const bonus of CRYSTAL_BONUSES) expect(crystalBonus(bonus.id)).toBe(bonus);
    for (const id of [LORD, MASTER, "frame.living", "back.obsidian-hex", ""]) expect(crystalBonus(id), id).toBeUndefined();
  });

  it("is worn in the place of its kind, but for the Eye, which is not worn", () => {
    const worn = Object.fromEntries(CRYSTAL_BONUSES.flatMap(({ kind, id }) => (loadoutPlace(kind) === undefined ? [] : [[loadoutPlace(kind), id]])));
    expect(Object.keys(worn)).toEqual(["back", "plate", "frame", "medallion", "slam", "entrance", "material", "victory", "theme"]);
    expect(checkLoadout(worn, at(30))).toEqual({ ok: true, loadout: worn });
    expect(checkLoadout(worn, at(28))).toEqual({ ok: false, error: "not_owned" });
    expect(cleanLoadout(worn, at(28))).toEqual({ ...worn, theme: undefined });
  });
});

describe("a reward", () => {
  it("is no item of the catalogue, but is found by its id like one", () => {
    for (const { id, kind, name } of REWARDS) {
      expect(id).toMatch(/^reward\.[a-z]+\.[a-z-]+$/u);
      expect(getStoreItem(id), id).toBeUndefined();
      expect(getWearable(id)).toMatchObject({ id, kind, name });
      if (kind !== "eye") expect(loadoutPlace(kind), id).toBeDefined();
    }
    expect(STORE_CATALOG.filter((item) => item.id.startsWith("reward."))).toEqual([]);
    expect(getWearable("back.obsidian-hex")).toBe(getStoreItem("back.obsidian-hex"));
    expect(getWearable("reward.title.of-tomorrow")).toBeUndefined();
  });

  it("is worn in its place by who has it, and by nobody else", () => {
    const look = { title: LORD, back: MASTER };
    expect(checkLoadout(look, [LORD, MASTER])).toEqual({ ok: true, loadout: look });
    expect(checkLoadout(look, [LORD])).toEqual({ ok: false, error: "not_owned" });
    expect(checkLoadout({ title: MASTER }, [LORD, MASTER])).toEqual({ ok: false, error: "wrong_item" });
    expect(cleanLoadout(look, [LORD])).toEqual({ title: LORD });
    expect(titleName(LORD)).toBe("Lord of Doubles");
  });

  it("is seen by the others, and one newer than this version is read as the standard look without harm to the rest", () => {
    const look = { title: LORD, back: MASTER, frame: "frame.clockwork" };
    expect(publicLoadoutSchema.parse(look)).toEqual(look);
    expect(publicLoadoutSchema.parse({ ...look, title: "reward.title.of-tomorrow", back: "reward.back.of-tomorrow" })).toEqual({ frame: "frame.clockwork" });
  });
});
