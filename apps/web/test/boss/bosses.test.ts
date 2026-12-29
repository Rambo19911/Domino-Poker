import { existsSync } from "node:fs";
import { join } from "node:path";

import { getStoreItem, publicLoadoutSchema, vaultLevels } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { BOSS_BEHAVIORS, bossBehaviors, BOSS_FACES, BOSS_LOOKS, bossNames } from "../../lib/boss/bosses";
import { locales } from "../../lib/i18n";
import { shopMessagesOf } from "../../lib/store/texts";

/** The three bosses at a table: seat 1 is the Architect's, 2 the Warden's, 3 the Raider's. */

it("each plays its own way, and only against the player at seat 0", () => {
  expect(BOSS_BEHAVIORS.map(({ objective }) => objective)).toEqual(["inclusion", "inclusion", "denyHuman", "aggressiveVsHuman"]);
  for (const kind of ["weekly", "silver"] as const) expect(bossBehaviors({ kind })).toEqual(BOSS_BEHAVIORS);
});

it("all three attack in a game on an obsidian ticket", () => {
  expect(bossBehaviors({ kind: "obsidian" }).map(({ objective }) => objective)).toEqual(["inclusion", "aggressiveVsHuman", "aggressiveVsHuman", "aggressiveVsHuman"]);
});

describe("what they wear", () => {
  it("is the design's, with every tile of the vault a relic and no title", () => {
    const vault = "3333333333333333333333333333";
    expect(BOSS_LOOKS).toEqual([
      { frame: "frame.astrolabe", back: "back.golden-filigree", material: "mat.marble", plate: "plate.gold", slam: "slam.gold-sparks", victory: "victory.coin-rain", vault },
      { frame: "frame.clockwork", back: "back.obsidian-circuit", material: "mat.obsidian", plate: "plate.steel", slam: "slam.frost", victory: "victory.fireworks", vault },
      { frame: "frame.molten-obsidian", back: "back.crimson-deco", material: "mat.gold", plate: "plate.amethyst", slam: "slam.phoenix", victory: "victory.fireworks", vault }
    ]);
  });

  it("is all in the Store, each thing in the place it is made for", () => {
    for (const look of BOSS_LOOKS) {
      const { vault, crest: _none, ...things } = look!;
      for (const id of Object.values(things)) expect(getStoreItem(id!), id).toBeDefined();
      // Every table reads a look through this: what it drops would not be seen.
      expect(publicLoadoutSchema.parse(look)).toEqual(look);
      expect(vault).toHaveLength(vaultLevels([]).length);
    }
  });
});

it("each has a portrait of its own that is there", () => {
  expect(BOSS_FACES).toEqual(["architect", "warden", "raider"].map((name) => `/assets/shop/boss/${name}-face.webp`));
  for (const face of BOSS_FACES) expect(existsSync(join(import.meta.dirname, "../../public", face)), face).toBe(true);
});

it("each is called as in the arena, in every language", () => {
  for (const { code: locale } of locales) {
    const { bossArchitect, bossWarden, bossRaider } = shopMessagesOf(locale);
    expect(bossNames(locale), locale).toEqual([bossArchitect, bossWarden, bossRaider]);
  }
});
