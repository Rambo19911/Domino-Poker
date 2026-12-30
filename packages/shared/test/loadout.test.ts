import { getFullSet } from "@domino-poker/core";
import { describe, expect, it } from "vitest";

import {
  checkLoadout,
  cleanLoadout,
  crestSetting,
  listLook,
  listLookSchema,
  getStoreItem,
  loadoutPlace,
  NO_FACTS,
  ownedWithRewards,
  publicLoadoutSchema,
  SEASON_SETS,
  vaultLevel,
  vaultString,
  type SeasonId
} from "../src/index.js";

/** One item for every place, and the vault, as the shop would list them for their owner. */
const everyPlace = {
  back: "back.obsidian-hex",
  material: "mat.jade",
  frame: "frame.clockwork",
  title: "title.night-owl",
  plate: "plate.gold",
  medallion: "emblem.owl",
  banner: "banner.aurora",
  slam: "slam.frost",
  victory: "victory.coin-rain",
  theme: "theme.rain",
  sound: "sound.wood"
};
const { theme: _theme, sound: _sound, ...publicPlaces } = everyPlace;
const ownsAll = Object.values(everyPlace);
const notObjects = [undefined, null, "frame.clockwork", 7, [], ["frame.clockwork"]];

describe("loadoutPlace", () => {
  it("leads from the kind of an item back to the place it is worn in", () => {
    for (const [place, id] of Object.entries(everyPlace)) {
      const kind = getStoreItem(id)?.kind;
      expect(kind && loadoutPlace(kind), id).toBe(place);
    }
  });

  it("has no place for what is not worn", () => {
    for (const kind of ["vault_tier", "sticker_pack", "bot_assistant", "eye"] as const) expect(loadoutPlace(kind)).toBeUndefined();
  });
});

describe("cleanLoadout", () => {
  it("keeps an owned item in every place", () => {
    expect(cleanLoadout(everyPlace, ownsAll)).toEqual(everyPlace);
  });

  it.each([
    ["a field it does not know", { hat: "frame.clockwork" }],
    ["a field named like an object's own method", { constructor: "frame.clockwork" }],
    ["an id it does not know", { frame: "frame.from-the-future" }],
    ["an item of another place", { frame: "back.obsidian-hex" }],
    ["an item the player does not own", { frame: "frame.astrolabe" }],
    ["a value that is no id", { frame: 5 }],
    ["a vault of the wrong length", { vault: "123" }],
    ["a vault of the right length, as it is computed and never chosen", { vault: "3".repeat(28) }]
  ])("drops %s and keeps the rest", (_what, bad) => {
    const owned = [...ownsAll, "frame.from-the-future"];
    expect(cleanLoadout({ ...bad, title: "title.night-owl" }, owned)).toEqual({ title: "title.night-owl" });
  });

  it("reads anything that is no object as the standard look", () => {
    for (const raw of notObjects) expect(cleanLoadout(raw, ownsAll)).toEqual({});
  });
});

describe("checkLoadout", () => {
  it("accepts owned items in their places, and nothing worn at all", () => {
    expect(checkLoadout(everyPlace, ownsAll)).toEqual({ ok: true, loadout: everyPlace });
    expect(checkLoadout({}, [])).toEqual({ ok: true, loadout: {} });
  });

  it.each([
    ["unknown_field", { hat: "frame.clockwork" }],
    ["unknown_field", { constructor: "frame.clockwork" }],
    ["unknown_field", { vault: "0".repeat(28) }],
    ["wrong_item", { frame: "frame.from-the-future" }],
    ["wrong_item", { frame: "back.obsidian-hex" }],
    ["wrong_item", { frame: null }],
    ["not_owned", { frame: "frame.astrolabe" }]
  ])("answers %s to %j, also beside a good choice", (error, bad) => {
    expect(checkLoadout({ title: "title.night-owl", ...bad }, ownsAll)).toEqual({ ok: false, error });
  });

  describe("with something in it that was worn and is not the player's any more", () => {
    const [LOST, TITLE] = ["reward.frame.living", "title.night-owl"];

    it("leaves that out and takes the rest: the page may not have heard of it yet", () => {
      expect(checkLoadout({ frame: LOST, title: TITLE }, ownsAll, { frame: LOST })).toEqual({ ok: true, loadout: { title: TITLE } });
      expect(checkLoadout({ frame: LOST }, ownsAll, { frame: LOST, title: TITLE })).toEqual({ ok: true, loadout: {} });
    });

    it("refuses what is put on only now, in that place or in another, and what is wrong besides", () => {
      expect(checkLoadout({ frame: LOST, title: TITLE }, ownsAll)).toEqual({ ok: false, error: "not_owned" });
      expect(checkLoadout({ frame: LOST }, ownsAll, { frame: "frame.astrolabe" })).toEqual({ ok: false, error: "not_owned" });
      expect(checkLoadout({ frame: LOST, back: "back.crimson-deco" }, ownsAll, { frame: LOST })).toEqual({ ok: false, error: "not_owned" });
      expect(checkLoadout({ frame: LOST, hat: "x" }, ownsAll, { frame: LOST })).toEqual({ ok: false, error: "unknown_field" });
      expect(checkLoadout({ frame: LOST }, ownsAll, null)).toEqual({ ok: false, error: "not_owned" });
    });
  });

  it("refuses anything that is no object", () => {
    for (const raw of notObjects) expect(checkLoadout(raw, ownsAll)).toEqual({ ok: false, error: "not_an_object" });
  });
});

describe("the look of a season", () => {
  it.each<SeasonId>(["winter", "spring", "summer", "autumn"])("%s: is worn in the place of a theme by who has it, and by nobody else", (season) => {
    const look = `reward.theme.${season}`;
    expect(checkLoadout({ theme: look }, [look])).toEqual({ ok: true, loadout: { theme: look } });
    expect(checkLoadout({ theme: look }, SEASON_SETS[season])).toEqual({ ok: false, error: "not_owned" });
    expect(cleanLoadout({ theme: look, frame: everyPlace.frame }, [everyPlace.frame])).toEqual({ frame: everyPlace.frame });
    expect(checkLoadout({ back: look }, [look])).toEqual({ ok: false, error: "wrong_item" });
  });

  it("goes with the team where the team's crystal gave it: who leaves has the standard look, and not one they wore before", () => {
    const worn = { theme: "reward.theme.crystal-cave", frame: everyPlace.frame };
    const owns = (teamLevel: number): readonly string[] => ownedWithRewards([everyPlace.frame, "theme.rain", ...SEASON_SETS.winter], { ...NO_FACTS, teamLevel });
    expect(checkLoadout(worn, owns(29))).toEqual({ ok: true, loadout: worn });
    for (const level of [28, 0]) expect(cleanLoadout(worn, owns(level)), `level ${level}`).toEqual({ frame: everyPlace.frame });
  });
});

describe("publicLoadoutSchema", () => {
  const vault = "0123".repeat(7);

  it("carries every public place and the vault, and never the private choice", () => {
    expect(publicLoadoutSchema.parse({ ...everyPlace, vault })).toEqual({ ...publicPlaces, vault });
  });

  it.each([
    { vault: "0".repeat(27) },
    { vault: "0".repeat(29) },
    { vault: "4".repeat(28) },
    { vault: 0 },
    { back: "back.from-the-future" },
    { back: "frame.clockwork" },
    { hat: "frame.clockwork" }
  ])("reads %j as the standard look and keeps the rest", (bad) => {
    expect(publicLoadoutSchema.parse({ ...bad, frame: "frame.clockwork" })).toEqual({ frame: "frame.clockwork" });
  });
});

describe("the entrance", () => {
  it("is seen by everybody at a table, and one this version does not know costs nothing of the rest", () => {
    const look = { entrance: "reward.entrance.grand", frame: "frame.clockwork" };
    expect(publicLoadoutSchema.parse(look)).toEqual(look);
    for (const entrance of ["reward.entrance.of-tomorrow", "frame.clockwork", 7]) expect(publicLoadoutSchema.parse({ ...look, entrance })).toEqual({ frame: "frame.clockwork" });
  });
});

describe("the crest of the team", () => {
  const code = "3-7-12-4-11-2-v1";

  it("gets a richer setting with every fifth level of the crystal, up to the twentieth", () => {
    expect([0, 4, 5, 9, 10, 14, 15, 19, 20, 30].map(crestSetting)).toEqual([0, 0, 5, 5, 10, 10, 15, 15, 20, 20]);
  });

  it.each([0, 5, 10, 15, 20])("is seen by everybody, in the setting of level %i", (setting) => {
    expect(publicLoadoutSchema.parse({ frame: "frame.clockwork", crest: { code, setting } })).toEqual({ frame: "frame.clockwork", crest: { code, setting } });
  });

  it("is drawn without a setting where that is one of a later release", () => {
    for (const setting of [25, "5", undefined]) expect(publicLoadoutSchema.parse({ crest: { code, setting } })).toEqual({ crest: { code, setting: 0 } });
  });

  it("is left out where it can not be drawn, and costs nothing else of the look", () => {
    for (const crest of ["", null, code, {}, { code: "" }, { code: "../../etc", setting: 5 }, { code: "9-1-1-1-1-1-v1", setting: 5 }]) {
      expect(publicLoadoutSchema.parse({ frame: "frame.clockwork", crest })).toEqual({ frame: "frame.clockwork" });
    }
  });

  it("can not be chosen: it follows from the team", () => {
    const crest = { code, setting: 20 };
    expect(checkLoadout({ crest }, ownsAll)).toEqual({ ok: false, error: "unknown_field" });
    expect(cleanLoadout({ crest, frame: "frame.clockwork" }, ownsAll)).toEqual({ frame: "frame.clockwork" });
  });
});

describe("the vault", () => {
  it("is absent while no tile is engraved", () => {
    expect(vaultString([])).toBeUndefined();
    expect(vaultString(ownsAll)).toBeUndefined();
  });

  it("has one digit per tile, in the order of the full set", () => {
    getFullSet().forEach((tile, index) => {
      const vault = vaultString([`vault.${tile.side1}-${tile.side2}.2`]);
      expect(vault).toBe("0".repeat(index) + "2" + "0".repeat(27 - index));
    });
  });

  it("shows the highest owned level, whatever the order of the purchases", () => {
    const vault = vaultString(["vault.3-6.1", "vault.3-6.3", "vault.3-6.2", "vault.0-0.1"]);
    expect(vaultLevel(vault, { side1: 3, side2: 6 })).toBe(3);
    expect(vaultLevel(vault, { side1: 0, side2: 0 })).toBe(1);
    expect(vaultLevel(vault, { side1: 6, side2: 6 })).toBe(0);
  });

  it("gives 6-3 and 3-6 the same level", () => {
    const vault = vaultString(["vault.3-6.2"]);
    expect(vaultLevel(vault, { side1: 6, side2: 3 })).toBe(2);
    expect(vaultLevel(vault, { side1: 3, side2: 6 })).toBe(2);
  });

  it("ignores ids that name no tile or no level", () => {
    expect(
      vaultString(["vault.6-3.1", "vault.0-7.1", "vault.0-0.0", "vault.0-0.4", "vault.0-0", "xvault.0-0.1", "vault.0-0.11"])
    ).toBeUndefined();
  });

  it("reads a missing or broken vault as standard tiles", () => {
    for (const vault of [undefined, "", "333", "3".repeat(29), "9".repeat(28)]) {
      expect(vaultLevel(vault, { side1: 0, side2: 0 })).toBe(0);
    }
  });
});

describe("the look in a list", () => {
  it("is the frame, the title and the plate, and nothing else of what a player wears", () => {
    expect(listLook({ ...everyPlace, vault: "3".repeat(28) })).toEqual({
      frame: everyPlace.frame,
      title: everyPlace.title,
      plate: everyPlace.plate
    });
    expect(listLook({ back: everyPlace.back })).toEqual({});
  });

  it("reads one bad field as missing and keeps the rest", () => {
    expect(listLookSchema.parse({ frame: 7, title: "title.of-tomorrow", plate: everyPlace.plate })).toEqual({ plate: everyPlace.plate });
  });
});
