/**
 * What a bot wears: things of the Store, dearer the stronger the bot is, so that a player sees
 * what there is to save for. It follows from the table and the seat alone, so nobody stores it:
 * whoever asks again, a restarted server too, is given the same look.
 */
import { createSeededRng } from "@domino-poker/core/multiplayer";

import type { PublicLoadout } from "./loadout.js";
import { STORE_CATALOG, type StoreItemKind } from "./store-catalog.js";

export type BotLookTier = "low" | "middle" | "high";

/** The places a bot fills. The effects of a slam and of a victory are left to the bosses. */
const KINDS = {
  back: "tile_back",
  material: "tile_material",
  frame: "avatar_frame",
  title: "title",
  plate: "nameplate"
} as const satisfies { readonly [P in keyof PublicLoadout]?: StoreItemKind };

type BotPlace = keyof typeof KINDS;
type Prices = readonly [from: number, to: number];

const everyPlace = (prices: Prices): Readonly<Record<BotPlace, Prices>> => ({ back: prices, material: prices, frame: prices, title: prices, plate: prices });

const PRICES: Readonly<Record<BotLookTier, Readonly<Record<BotPlace, Prices>>>> = {
  low: everyPlace([0, 75_000]),
  middle: everyPlace([100_000, 350_000]),
  high: {
    back: [250_000, Infinity],
    material: [250_000, Infinity],
    frame: [300_000, Infinity],
    title: [160_000, Infinity],
    plate: [300_000, Infinity]
  }
};

/** At a game's table, and at a room's with one person in it: the seats 1 to 3. */
const BOTS = 3;

/** Only what anyone can buy on any day: a bot does not show off what a player cannot have. */
function itemsAt(place: BotPlace, [from, to]: Prices): readonly string[] {
  return STORE_CATALOG.filter(
    (item) => item.kind === KINDS[place] && !item.hidden && !item.retired && item.season === undefined && item.price >= from && item.price <= to
  ).map((item) => item.id);
}

/**
 * `seed`: the room's or the game's id. The bots of one table take turns in one shuffled list,
 * so no two wear the same: where the list is too short for them, some have the standard look.
 * A bot in a room's first seat, which a person has left, comes last: a list that is just enough
 * for the other three has nothing for it, whoever sits there, so no look changes when one of them
 * leaves too. The look has a chance of its own (`:look`) from a generator that deals no
 * tiles, so it tells nothing of the hands.
 */
export function botLoadout(seed: string, seat: number, tier: BotLookTier): PublicLoadout {
  const pick = (place: BotPlace): string | undefined => {
    const chance = createSeededRng(`${seed}:look:${place}`);
    const items = itemsAt(place, PRICES[tier][place]);
    const shuffled = [...items, ...Array.from({ length: BOTS - items.length }, () => undefined)]
      .map((id) => ({ id, at: chance() }))
      .sort((a, b) => a.at - b.at);
    if (seat === 0 && shuffled.length === BOTS) return undefined;
    return shuffled[seat % shuffled.length]?.id;
  };
  return { back: pick("back"), material: pick("material"), frame: pick("frame"), title: pick("title"), plate: pick("plate") };
}
