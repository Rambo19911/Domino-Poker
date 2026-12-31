import { describe, expect, it } from "vitest";

import { botLoadout, publicLoadoutSchema, STORE_CATALOG, type BotLookTier, type StoreItem, type StoreItemKind } from "../src/index.js";

/** What a bot wears: things of the Store as dear as the bot is strong, the same for the same table and seat. */

const TIERS: readonly BotLookTier[] = ["low", "middle", "high"];
const KINDS = { back: "tile_back", material: "tile_material", frame: "avatar_frame", title: "title", plate: "nameplate" } as const satisfies Record<string, StoreItemKind>;
type Place = keyof typeof KINDS;
const PLACES = Object.keys(KINDS) as Place[];

/** The prices each place may have, from the design's table. */
const RANGE: Readonly<Record<BotLookTier, (place: Place) => readonly [number, number]>> = {
  low: () => [0, 75_000],
  middle: () => [100_000, 350_000],
  high: (place) => [{ back: 250_000, material: 250_000, frame: 300_000, plate: 300_000, title: 160_000 }[place], Infinity]
};

/** What the Store sells to anyone, all year, for this place at this tier. */
const onSale = (tier: BotLookTier, place: Place): string[] => {
  const [from, to] = RANGE[tier](place);
  const sold = (item: StoreItem) => item.hidden === undefined && item.season === undefined && item.retired === undefined;
  return STORE_CATALOG.filter((item) => item.kind === KINDS[place] && sold(item) && item.price >= from && item.price <= to).map((item) => item.id);
};

const seeds = Array.from({ length: 300 }, (_, at) => `room-${at}`);

describe.each(TIERS)("a bot of the %s tier", (tier) => {
  it("wears things in its five places alone, each a thing for that place", () => {
    for (const seed of seeds.slice(0, 20)) {
      const look = botLoadout(seed, 1, tier);
      expect(Object.keys(look).sort()).toEqual([...PLACES].sort());
      // Every table reads a look through this: what it drops would not be seen.
      expect(publicLoadoutSchema.parse(look)).toEqual(look);
    }
  });

  it.each(PLACES)("over many tables wears everything the Store sells at its prices, and nothing else (%s)", (place) => {
    const sold = onSale(tier, place);
    expect(sold.length, "the Store sells something at these prices").toBeGreaterThan(0);
    const worn = new Set(seeds.flatMap((seed) => ([1, 2, 3] as const).map((seat) => botLoadout(seed, seat, tier)[place])));
    worn.delete(undefined);
    expect([...worn].sort()).toEqual([...sold].sort());
  });

  it.each(PLACES)("shares nothing with the other two at its table: with too little to choose from, some have the standard look (%s)", (place) => {
    const enough = Math.min(3, onSale(tier, place).length);
    for (const seed of seeds) {
      const worn = ([1, 2, 3] as const).map((seat) => botLoadout(seed, seat, tier)[place]).filter((id) => id !== undefined);
      expect(worn, seed).toHaveLength(enough);
      expect(new Set(worn).size, seed).toBe(enough);
    }
  });
});

it("is the same for the same table and seat, however often it is asked, and another at another table", () => {
  expect(botLoadout("room-1", 2, "middle")).toEqual(botLoadout("room-1", 2, "middle"));
  const looks = seeds.slice(0, 50).map((seed) => JSON.stringify(botLoadout(seed, 2, "middle")));
  expect(new Set(looks).size).toBeGreaterThan(40);
});

it.each(TIERS)("at a room's table, where a bot can take any seat, no two of four wear the same, and as many as can wear something (%s)", (tier) => {
  for (const seed of seeds) {
    const four = ([0, 1, 2, 3] as const).map((seat) => botLoadout(seed, seat, tier));
    for (const place of PLACES) {
      const worn = four.map((look) => look[place]).filter((id) => id !== undefined);
      expect(new Set(worn).size, `${seed} ${place}`).toBe(worn.length);
      expect(worn, `${seed} ${place}`).toHaveLength(Math.min(4, onSale(tier, place).length));
    }
  }
});

it("is never made of a season's goods, which a player finds in the Store only in their season", () => {
  const seasonal = new Set(STORE_CATALOG.filter((item) => item.season !== undefined).map((item) => item.id));
  expect(seasonal.size).toBe(16);
  const worn = TIERS.flatMap((tier) => seeds.flatMap((seed) => ([0, 1, 2, 3] as const).flatMap((seat) => Object.values(botLoadout(seed, seat, tier)))));
  expect(worn.filter((id) => typeof id === "string" && seasonal.has(id))).toEqual([]);
});
