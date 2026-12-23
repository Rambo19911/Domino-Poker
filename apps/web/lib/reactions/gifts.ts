import { GIFT_PRICES, type GiftId } from "@domino-poker/shared";

import { readLocalStorage, writeLocalStorage } from "../safeStorage";

/** From the smallest price to the largest. */
export const GIFTS = Object.keys(GIFT_PRICES) as readonly GiftId[];

/** The names of goods are the same in every language. */
const NAMES: Readonly<Record<GiftId, string>> = {
  "gift.espresso": "Espresso",
  "gift.clover": "Clover",
  "gift.horseshoe": "Horseshoe",
  "gift.rose": "Rose",
  "gift.bell": "Bell",
  "gift.truffles": "Truffles",
  "gift.sundae": "Sundae",
  "gift.cigar": "Cigar",
  "gift.dice": "Dice",
  "gift.whiskey": "Whiskey",
  "gift.champagne": "Champagne",
  "gift.mushroom": "Mushroom",
  "gift.watch": "Pocket Watch",
  "gift.one-one": "One-One",
  "gift.sapphire": "Sapphire",
  "gift.crown": "Crown"
};

export const giftName = (id: GiftId): string => NAMES[id];

const ASK_OVER = 5_000;
const CONFIRMED_KEY = "domino-poker-gift-confirmed";

/** Only the first dear gift from this browser is asked about once more. */
export const mustConfirm = (id: GiftId): boolean => GIFT_PRICES[id] > ASK_OVER && readLocalStorage(CONFIRMED_KEY) === null;
export const rememberConfirmed = (): void => void writeLocalStorage(CONFIRMED_KEY, "1");
