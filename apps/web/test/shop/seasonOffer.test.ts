import { SEASON_SETS, type SeasonId } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import type { ItemState, Shopper } from "../../lib/store/itemState";
import { seasonOffer, type SeasonOffer } from "../../lib/store/seasonOffer";

const LOOK = "reward.theme.winter";
const [BACK, FRAME, EMBLEM, BANNER] = SEASON_SETS.winter as [string, string, string, string]; // 250,000 + 300,000 + 250,000 + 150,000
const ALL = [BACK, FRAME, EMBLEM, BANNER];
const ALL_WORN = { theme: LOOK, back: BACK, frame: FRAME, medallion: EMBLEM, banner: BANNER };

const rich: Shopper = { signedIn: true, balance: 1_000_000, owned: [], loadout: {}, season: "winter" };
const guest: Shopper = { signedIn: false, balance: null, owned: [], loadout: {}, season: "winter" };

const winter = (shopper: Shopper): SeasonOffer => {
  const offer = seasonOffer("winter", shopper, ["winter"]);
  if (offer === null) throw new Error("no offer");
  return offer;
};

const FOR_SALE: ItemState = { kind: "forSale", askFirst: true };
const OFF_SEASON: ItemState = { kind: "offSeason", season: "winter" };
const TO_WEAR: ItemState = { kind: "ownedToWear" };

describe("the offer of a season's whole collection", () => {
  it.each<[string, Shopper, { readonly have: number; readonly oneByOne: number; readonly price: number; readonly state: ItemState; readonly wearAll?: true }]>([
    // Who, what they have of the four, what the rest costs one by one and at once, what can be done, and whether there is a whole to put on.
    ["none, and enough coins", rich, { have: 0, oneByOne: 950_000, price: 855_000, state: FOR_SALE }],
    ["none, and just enough coins", { ...rich, balance: 855_000 }, { have: 0, oneByOne: 950_000, price: 855_000, state: FOR_SALE }],
    ["none, and too few coins", { ...rich, balance: 800_000 }, { have: 0, oneByOne: 950_000, price: 855_000, state: { kind: "short", missing: 55_000 } }],
    ["none, and off season", { ...rich, season: "summer" }, { have: 0, oneByOne: 950_000, price: 855_000, state: OFF_SEASON }],
    ["one", { ...rich, owned: [FRAME] }, { have: 1, oneByOne: 650_000, price: 650_000, state: FOR_SALE }],
    ["one, and too few coins", { ...rich, owned: [FRAME], balance: 0 }, { have: 1, oneByOne: 650_000, price: 650_000, state: { kind: "short", missing: 650_000 } }],
    ["one, and off season", { ...rich, owned: [FRAME], season: "summer" }, { have: 1, oneByOne: 650_000, price: 650_000, state: OFF_SEASON }],
    ["two", { ...rich, owned: [FRAME, BACK] }, { have: 2, oneByOne: 400_000, price: 400_000, state: FOR_SALE }],
    ["three", { ...rich, owned: [FRAME, BACK, EMBLEM] }, { have: 3, oneByOne: 150_000, price: 150_000, state: FOR_SALE }],
    ["three, all of them worn", { ...rich, owned: [FRAME, BACK, EMBLEM], loadout: { frame: FRAME, back: BACK, medallion: EMBLEM } }, { have: 3, oneByOne: 150_000, price: 150_000, state: FOR_SALE }],
    ["all, nothing worn", { ...rich, owned: [...ALL, LOOK] }, { have: 4, oneByOne: 0, price: 0, state: TO_WEAR, wearAll: true }],
    ["all, off season and without a coin", { ...rich, owned: [...ALL, LOOK], season: "summer", balance: 0 }, { have: 4, oneByOne: 0, price: 0, state: TO_WEAR, wearAll: true }],
    ["all, by a list that does not name the look", { ...rich, owned: ALL }, { have: 4, oneByOne: 0, price: 0, state: TO_WEAR, wearAll: true }],
    ["all, the goods worn but not the look", { ...rich, owned: [...ALL, LOOK], loadout: { ...ALL_WORN, theme: "theme.rain" } }, { have: 4, oneByOne: 0, price: 0, state: TO_WEAR, wearAll: true }],
    ["all, the look worn but one of the goods not", { ...rich, owned: [...ALL, LOOK], loadout: { ...ALL_WORN, banner: undefined } }, { have: 4, oneByOne: 0, price: 0, state: { kind: "worn" }, wearAll: true }],
    ["all, and all five worn", { ...rich, owned: [...ALL, LOOK], loadout: { ...ALL_WORN, title: "title.night-owl" } }, { have: 4, oneByOne: 0, price: 0, state: { kind: "worn" } }],
    ["a guest's nothing", guest, { have: 0, oneByOne: 950_000, price: 855_000, state: { kind: "guest" } }],
    ["a guest's nothing, off season", { ...guest, season: "summer" }, { have: 0, oneByOne: 950_000, price: 855_000, state: OFF_SEASON }],
    ["none, and the balance is not known yet", { ...rich, balance: null }, { have: 0, oneByOne: 950_000, price: 855_000, state: { kind: "loading" } }],
    ["all, and what is worn is not known yet", { ...rich, owned: [...ALL, LOOK], loadout: null }, { have: 4, oneByOne: 0, price: 0, state: { kind: "loading" } }]
  ])("%s", (_who, shopper, { have, oneByOne, price, state, wearAll }) => {
    const offer = winter(shopper);
    expect(offer.item).toEqual({ id: LOOK, kind: "theme", name: "Winter", season: "winter", price });
    expect(offer.state).toEqual(state);
    expect(offer.set).toMatchObject({ have, need: 4, oneByOne, price });
    expect(offer.set.missing).toHaveLength(4 - have);
    expect(offer.wearAll).toEqual(wearAll === true ? ALL_WORN : null);
  });

  it("is not there while the season's look is not ready, whatever is owned", () => {
    for (const owned of [[], [FRAME], ALL]) {
      expect(seasonOffer("winter", { ...rich, owned }, [])).toBeNull();
      expect(seasonOffer("winter", { ...rich, owned }, ["spring", "summer", "autumn"])).toBeNull();
    }
  });

  it("is not there until it is known what is owned: the price follows from that", () => {
    expect(seasonOffer("winter", { ...rich, owned: null }, ["winter"])).toBeNull();
  });

  it("is of each season its own", () => {
    const seasons = Object.keys(SEASON_SETS) as SeasonId[];
    const offers = seasons.map((season) => seasonOffer(season, { ...rich, owned: SEASON_SETS[season] }, seasons));
    expect(offers.map((offer) => [offer?.item.id, offer?.item.name, offer?.item.season])).toEqual([
      ["reward.theme.winter", "Winter", "winter"],
      ["reward.theme.spring", "Spring", "spring"],
      ["reward.theme.summer", "Summer", "summer"],
      ["reward.theme.autumn", "Autumn", "autumn"]
    ]);
    expect(offers[3]?.wearAll).toEqual({ theme: "reward.theme.autumn", back: "back.amber-oak", frame: "frame.amber-oak", medallion: "emblem.amber-oak", banner: "banner.amber-oak" });
  });
});
