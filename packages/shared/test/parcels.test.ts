import { describe, expect, it } from "vitest";

import { CRYSTAL_BONUSES, parcelsSchema, parcelThing, REWARDS, STORE_CATALOG, THING_KINDS, TROPHY_IDS } from "../src/index.js";

describe("what lies in a box", () => {
  /** Earned with a purchase: the store shows them there and then. */
  const WITH_A_PURCHASE = ["reward.back.master-vault", "reward.theme.winter", "reward.theme.spring", "reward.theme.summer", "reward.theme.autumn"];
  const earned = [...REWARDS, ...TROPHY_IDS.map((id) => ({ id }))].map(({ id }) => id);

  it("is whatever one earns, of every kind, but for what comes with a purchase", () => {
    expect(earned.filter((id) => parcelThing(id) === undefined)).toEqual(WITH_A_PURCHASE);
  });

  it("is each thing the crystal of a team opens, by its name", () => {
    expect(CRYSTAL_BONUSES.map(({ id }) => parcelThing(id))).toEqual(CRYSTAL_BONUSES.map(({ id, name, kind }) => ({ id, name, kind })));
  });

  it("is nothing that was bought, and nothing this version does not know", () => {
    for (const id of [...STORE_CATALOG.map((item) => item.id), "reward.frame.of-tomorrow", "trophy.of-tomorrow", ""]) expect(parcelThing(id), id).toBeUndefined();
  });

  it("is of a kind of the list, which names none that nothing is of", () => {
    expect(new Set(earned.flatMap((id) => parcelThing(id)?.kind ?? []))).toEqual(new Set(THING_KINDS));
  });

  it("is told with the level of the crystal and the team, as the coins it gives back are", () => {
    const parcel = { ref: "r", kind: "egg", coins: 0, item: "reward.frame.living", why: { of: "crystalBack", team: "Night Owls", level: 23 } };
    expect(parcelsSchema.parse({ parcels: [parcel] }).parcels).toEqual([parcel]);
  });

  it("is told of the league with the week, its level and the finished days, and with none of them it is left out", () => {
    const parcel = { ref: "league:20261221", kind: "club", coins: 28_000, item: null, why: { of: "leagueWeek", week: "20261221", level: 7, days: 4 } };
    const without = Object.keys(parcel.why).map((field) => ({ ...parcel, why: { ...parcel.why, [field]: undefined } }));
    expect(parcelsSchema.parse({ parcels: [parcel, ...without, { ...parcel, why: { ...parcel.why, days: 0 } }] }).parcels).toEqual([parcel]);
  });
});
