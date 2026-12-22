import { getFullSet, isTrump, tileKey } from "@domino-poker/core";
import { describe, expect, it } from "vitest";

import { engravedName, getStoreItem, inVaultSet, nextEngraving, STORE_CATALOG, vaultSets, vaultString } from "../src/index.js";

const ENGRAVINGS = STORE_CATALOG.filter((item) => item.kind === "vault_tier");
const TILES = getFullSet().map(tileKey);
const DOUBLES = ["0-0", "1-1", "2-2", "3-3", "4-4", "5-5", "6-6"];
const TRUMPS = ["0-0", "0-1", "1-1", "1-2", "1-3", "1-4", "1-5", "1-6"];

const engraved = (tiles: readonly string[], ...levels: readonly number[]): string[] =>
  tiles.flatMap((tile) => levels.map((level) => `vault.${tile}.${level}`));
const pricesOf = (tile: string): (number | undefined)[] => engraved([tile], 1, 2, 3).map((id) => getStoreItem(id)?.price);

describe("the engravings in the catalogue", () => {
  it("are three for each of the 28 tiles, and there is no other", () => {
    expect(ENGRAVINGS.map((item) => item.id)).toEqual(engraved(TILES, 1, 2, 3));
    expect(ENGRAVINGS).toHaveLength(84);
  });

  it.each([
    [1, 588_000],
    [2, 2_590_000],
    [3, 8_120_000]
  ])("of level %i cost %i together", (level, sum) => {
    const prices = ENGRAVINGS.filter((item) => item.id.endsWith(`.${level}`)).map((item) => item.price);
    expect(prices).toHaveLength(28);
    expect(prices.reduce((total, price) => total + price, 0)).toBe(sum);
  });

  it("cost 11,298,000 in all", () => {
    expect(ENGRAVINGS.reduce((total, item) => total + item.price, 0)).toBe(11_298_000);
  });

  it.each([
    ["an ordinary tile", "3-6", [14_000, 65_000, 200_000]],
    ["an ace", "6-6", [28_000, 120_000, 380_000]],
    ["the ace that is no double", "0-6", [28_000, 120_000, 380_000]],
    ["a trump", "1-5", [28_000, 120_000, 380_000]],
    ["the double that is a trump", "0-0", [28_000, 120_000, 380_000]]
  ])("cost what %s costs (%s)", (_what, tile, prices) => {
    expect(pricesOf(tile)).toEqual(prices);
  });

  it("each need the level before, and the first needs nothing", () => {
    expect(ENGRAVINGS.map((item) => item.requires)).toEqual(
      TILES.flatMap((tile) => [undefined, `vault.${tile}.1`, `vault.${tile}.2`])
    );
  });

  it("have a name of their own", () => {
    expect(engraved(["6-6"], 1, 2, 3).map((id) => getStoreItem(id)?.name)).toEqual(["Silver 6-6", "Gold 6-6", "Royal Relic 6-6"]);
    expect(new Set(ENGRAVINGS.map((item) => item.name)).size).toBe(84);
  });

  it("are on sale, all of them", () => {
    expect(ENGRAVINGS.filter((item) => item.hidden === true)).toEqual([]);
  });

  it("come one after another on a tile, whichever way round it is named, until it is finished", () => {
    const levels = [0, 1, 2, 3] as const;
    expect(levels.map((level) => nextEngraving({ side1: 3, side2: 6 }, level)?.id)).toEqual(["vault.3-6.1", "vault.3-6.2", "vault.3-6.3", undefined]);
    expect(nextEngraving({ side1: 6, side2: 3 }, 0)).toBe(getStoreItem("vault.3-6.1"));
  });

  it("are called by their level", () => {
    expect([engravedName(1), engravedName(2), engravedName(3)]).toEqual(["Silver", "Gold", "Royal Relic"]);
  });

  it("all of them make a vault of nothing but relics", () => {
    expect(vaultString(ENGRAVINGS.map((item) => item.id))).toBe("3".repeat(28));
  });
});

describe("the sets of the vault", () => {
  it("are empty while no tile is engraved, whatever else is owned", () => {
    const empty = { doubles: { have: 0, need: 7 }, trumps: { have: 0, need: 8 }, all: { have: 0, need: 28 } };
    expect(vaultSets([])).toEqual(empty);
    expect(vaultSets(["back.obsidian-hex", "vault.6-6", "vault.0-7.3"])).toEqual(empty);
  });

  it("count a double from gold on, and once", () => {
    expect(vaultSets(engraved(DOUBLES, 1)).doubles).toEqual({ have: 0, need: 7 });
    expect(vaultSets(engraved(DOUBLES, 1, 2)).doubles).toEqual({ have: 7, need: 7 });
    expect(vaultSets([...engraved(["6-6"], 1, 2, 3), ...engraved(["5-5"], 1, 2)]).doubles).toEqual({ have: 2, need: 7 });
  });

  it("count a trump only in relic, 0-0 and 1-1 among them", () => {
    expect(vaultSets(engraved(TRUMPS, 1, 2)).trumps).toEqual({ have: 0, need: 8 });
    expect(vaultSets(engraved(TRUMPS, 1, 2, 3))).toEqual({
      doubles: { have: 2, need: 7 },
      trumps: { have: 8, need: 8 },
      all: { have: 8, need: 28 }
    });
    expect(vaultSets(engraved(["2-2", "0-6", "3-6"], 1, 2, 3)).trumps.have).toBe(0);
  });

  it("hold the tiles they count", () => {
    const held = (set: Parameters<typeof inVaultSet>[0]) => getFullSet().filter((tile) => inVaultSet(set, tile)).map(tileKey);
    expect(held("doubles")).toEqual(DOUBLES);
    expect(held("trumps")).toEqual(getFullSet().filter(isTrump).map(tileKey));
    expect(held("all")).toEqual(TILES);
  });

  it("are full with the last relic, not before", () => {
    const last = "vault.6-6.3";
    const bought = engraved(TILES, 1, 2, 3).filter((id) => id !== last);
    expect(vaultSets(bought)).toEqual({ doubles: { have: 7, need: 7 }, trumps: { have: 8, need: 8 }, all: { have: 27, need: 28 } });
    expect(vaultSets([...bought, last]).all).toEqual({ have: 28, need: 28 });
  });
});
