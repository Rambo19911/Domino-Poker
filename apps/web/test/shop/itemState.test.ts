import { CRYSTAL_BONUSES, getStoreItem, SAGE_ITEM_IDS, STORE_CATALOG, type StoreItem } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { itemState, type Shopper } from "../../lib/store/itemState";

const item = (id: string): StoreItem => {
  const found = getStoreItem(id);
  if (found === undefined) throw new Error(`no ${id}`);
  return found;
};
const steel = item("frame.brushed-steel"); // 15,000
const casino = item("frame.gold-casino"); // 125,000
const moods = item("stickers.moods");
const frost = item("frame.sapphire-frost");
const [apprentice, tactician, sage, analyst, lab] = SAGE_ITEM_IDS.map(item) as [StoreItem, StoreItem, StoreItem, StoreItem, StoreItem];
const analystToCome: StoreItem = { ...analyst, hidden: true };
const labToCome: StoreItem = { ...lab, hidden: true };
const [, plate, , , , , , , , eye] = CRYSTAL_BONUSES as unknown as readonly StoreItem[] as [StoreItem, StoreItem, StoreItem, StoreItem, StoreItem, StoreItem, StoreItem, StoreItem, StoreItem, StoreItem];
const needsSteel: StoreItem = { ...casino, id: "frame.gold-casino", requires: steel.id };

const rich: Shopper = { signedIn: true, balance: 1_000_000, owned: [], loadout: {}, season: "summer" };
const guest: Shopper = { signedIn: false, balance: null, owned: [], loadout: {}, season: "summer" };

describe("the state of an item", () => {
  it.each<[string, StoreItem, Shopper, ReturnType<typeof itemState>]>([
    ["can be bought", steel, rich, { kind: "forSale", askFirst: false }],
    ["is asked about first from 100,000", casino, rich, { kind: "forSale", askFirst: true }],
    ["costs exactly what there is", steel, { ...rich, balance: 15_000 }, { kind: "forSale", askFirst: false }],
    ["is short of coins", casino, { ...rich, balance: 85_000 }, { kind: "short", missing: 40_000 }],
    ["needs another first", needsSteel, rich, { kind: "locked", requires: steel.id }],
    ["needs another that is owned", needsSteel, { ...rich, owned: [steel.id] }, { kind: "forSale", askFirst: true }],
    ["is out of season", frost, rich, { kind: "offSeason", season: "winter" }],
    ["is out of season for a guest too", frost, guest, { kind: "offSeason", season: "winter" }],
    ["is out of season where the server names none", frost, { ...rich, season: undefined }, { kind: "offSeason", season: "winter" }],
    ["is on sale in its season", frost, { ...rich, season: "winter" }, { kind: "forSale", askFirst: true }],
    ["is seen by a guest in its season", frost, { ...guest, season: "winter" }, { kind: "guest" }],
    ["is owned", steel, { ...rich, owned: [steel.id] }, { kind: "ownedToWear" }],
    ["is owned though out of season", frost, { ...rich, owned: [frost.id] }, { kind: "ownedToWear" }],
    ["is worn", steel, { ...rich, owned: [steel.id], loadout: { frame: steel.id } }, { kind: "worn" }],
    ["is owned and not for wearing", moods, { ...rich, owned: [moods.id] }, { kind: "owned" }],
    ["is seen by a guest", needsSteel, guest, { kind: "guest" }],
    ["is not known yet", steel, { ...rich, owned: null }, { kind: "loading" }],
    ["is a level of the Sage behind the one before", sage, { ...rich, owned: [apprentice.id] }, { kind: "locked", requires: tactician.id }],
    ["is a level that the Sage of before came with", sage, { ...rich, owned: ["bot.supportHuman"] }, { kind: "owned" }],
    ["is the level after those", analyst, { ...rich, balance: 2_500_000, owned: ["bot.supportHuman"] }, { kind: "forSale", askFirst: true }],
    ["is a level still to come", analystToCome, { ...rich, owned: ["bot.supportHuman"] }, { kind: "soon" }],
    ["is a level still to come, for a guest", labToCome, guest, { kind: "soon" }],
    ["is opened by a crystal of a higher level", plate, rich, { kind: "locked", level: 22 }],
    ["is opened by a crystal, for a guest", eye, guest, { kind: "locked", level: 30 }],
    ["is opened by a crystal, before anything is known", plate, { ...rich, balance: null, owned: null, loadout: null }, { kind: "locked", level: 22 }],
    ["has been opened by the crystal", plate, { ...rich, owned: [plate.id] }, { kind: "ownedToWear" }],
    ["has been opened by the crystal and is worn", plate, { ...rich, owned: [plate.id], loadout: { plate: plate.id } }, { kind: "worn" }],
    ["has been opened by the crystal and is not for wearing", eye, { ...rich, owned: [eye.id] }, { kind: "owned" }],
    ["waits for the balance", steel, { ...rich, balance: null }, { kind: "loading" }]
  ])("%s", (_what, what, shopper, state) => {
    expect(itemState(what, shopper)).toEqual(state);
  });

  it("wears an item only in its own place", () => {
    expect(itemState(steel, { ...rich, owned: [steel.id], loadout: { back: steel.id } })).toEqual({ kind: "ownedToWear" });
  });

  it("knows every item of the catalogue", () => {
    for (const each of STORE_CATALOG) expect(itemState(each, rich).kind).not.toBe("loading");
  });
});
