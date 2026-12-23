import { describe, expect, it } from "vitest";

import { isSeasonOpen, seasonAt, STORE_CATALOG, type SeasonId } from "../src/index.js";

const at = (iso: string): number => Date.parse(iso);

describe("the season", () => {
  it.each<[string, SeasonId, string]>([
    ["2026-12-01T00:00:00.000Z", "winter", "2027-03-01T00:00:00.000Z"],
    ["2026-12-31T23:59:59.999Z", "winter", "2027-03-01T00:00:00.000Z"],
    ["2027-01-01T00:00:00.000Z", "winter", "2027-03-01T00:00:00.000Z"],
    ["2027-02-28T23:59:59.999Z", "winter", "2027-03-01T00:00:00.000Z"],
    ["2027-03-01T00:00:00.000Z", "spring", "2027-06-01T00:00:00.000Z"],
    ["2027-05-31T23:59:59.999Z", "spring", "2027-06-01T00:00:00.000Z"],
    ["2027-06-01T00:00:00.000Z", "summer", "2027-09-01T00:00:00.000Z"],
    ["2027-08-31T23:59:59.999Z", "summer", "2027-09-01T00:00:00.000Z"],
    ["2027-09-01T00:00:00.000Z", "autumn", "2027-12-01T00:00:00.000Z"],
    ["2027-11-30T23:59:59.999Z", "autumn", "2027-12-01T00:00:00.000Z"],
    ["2027-12-01T00:00:00.000Z", "winter", "2028-03-01T00:00:00.000Z"]
  ])("at %s is %s, until %s", (now, id, end) => {
    expect(seasonAt(at(now))).toEqual({ id, endsAt: at(end) });
  });

  it("has the 29th of February in winter in a leap year", () => {
    expect(seasonAt(at("2028-02-28T23:59:59.999Z"))).toEqual({ id: "winter", endsAt: at("2028-03-01T00:00:00.000Z") });
    expect(seasonAt(at("2028-02-29T23:59:59.999Z")).id).toBe("winter");
    expect(seasonAt(at("2028-03-01T00:00:00.000Z")).id).toBe("spring");
  });

  it("is open alone, and closed from the very moment it ends", () => {
    const { endsAt } = seasonAt(at("2026-12-23T12:00:00.000Z"));
    const open = (now: number) => (["winter", "spring", "summer", "autumn"] as const).filter((season) => isSeasonOpen(season, now));
    expect(open(endsAt - 1)).toEqual(["winter"]);
    expect(open(endsAt)).toEqual(["spring"]);
  });
});

describe("the collection of a season", () => {
  it.each<[SeasonId, readonly string[]]>([
    ["winter", ["back.sapphire-frost", "frame.sapphire-frost", "emblem.snowflake", "banner.crystal-palace"]],
    ["spring", ["back.emerald-scales", "frame.botanical", "emblem.spring", "banner.sanctuary"]],
    ["summer", ["back.golden-sunburst", "frame.solar-eclipse", "emblem.summer", "banner.eclipse"]],
    ["autumn", ["back.amber-oak", "frame.amber-oak", "emblem.amber-oak", "banner.amber-oak"]]
  ])("%s: a back, a frame, an emblem and a banner, all on sale", (season, ids) => {
    const items = STORE_CATALOG.filter((item) => item.season === season);
    expect(items.map(({ id }) => id)).toEqual(ids);
    expect(items.map(({ kind }) => kind)).toEqual(["tile_back", "avatar_frame", "medallion", "banner"]);
    expect(items.filter(({ hidden, retired }) => hidden || retired)).toEqual([]);
  });
});
