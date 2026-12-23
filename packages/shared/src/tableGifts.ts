import { z } from "zod";

/**
 * What a player can give another at a table, for coins: the one list, for every
 * game. The coins are gone: whoever is given it gets the gift by their avatar
 * until the round ends, and no coins. Nobody owns one, so none is in the store's
 * catalogue.
 */

/** Every gift and its price in coins. What a spend costs is read here by the server, never from a request. */
export const GIFT_PRICES = {
  "gift.espresso": 500,
  "gift.clover": 750,
  "gift.horseshoe": 1_000,
  "gift.rose": 1_500,
  "gift.bell": 2_000,
  "gift.truffles": 2_500,
  "gift.sundae": 3_000,
  "gift.cigar": 3_500,
  "gift.dice": 4_000,
  "gift.whiskey": 5_000,
  "gift.champagne": 6_000,
  "gift.mushroom": 7_000,
  "gift.watch": 8_500,
  "gift.one-one": 10_000,
  "gift.sapphire": 12_000,
  "gift.crown": 15_000
} as const;

export type GiftId = keyof typeof GIFT_PRICES;

/** The one reader of a gift from outside. An id this build does not know is not a gift: it has nothing to show for it. */
export const giftIdSchema = z.enum(Object.keys(GIFT_PRICES) as [GiftId, ...GiftId[]]);

/** A seat of any game's table. */
const giftSeat = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]);

/**
 * What a request to give says in every game; whose seat it comes from, the server knows.
 * `uuid` is the sender's own name for this one gift: the same request sent again carries the
 * same one, and is paid for and shown once.
 */
export const giftRequest = { toSeat: giftSeat, giftId: giftIdSchema, uuid: z.uuid().toLowerCase() };

export interface GiftRequest {
  readonly toSeat: z.infer<typeof giftSeat>;
  readonly giftId: GiftId;
  readonly uuid: string;
}

/** What everyone at the table is told of a gift, in every game. It is no move. */
export const tableGift = { fromSeat: giftSeat, toSeat: giftSeat, giftId: giftIdSchema };

export interface TableGift {
  readonly fromSeat: z.infer<typeof giftSeat>;
  readonly toSeat: z.infer<typeof giftSeat>;
  readonly giftId: GiftId;
}

/** What a seat shows of the gifts it was given in the round being played: the last one, and how many they were. */
export const seatGiftSchema = z.object({ giftId: giftIdSchema, count: z.number().int().min(1) });

export type SeatGift = z.infer<typeof seatGiftSchema>;
