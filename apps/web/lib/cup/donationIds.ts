import { newUuid } from "../newUuid";
import { readSessionStorage, writeSessionStorage } from "../safeStorage";

/** Whose gift, to which cup, and how much. */
export interface DonationName {
  readonly userId: string;
  readonly cupId: string;
  readonly amount: number;
}

/**
 * The id a gift is sent under. The same gift has the same id until the server says plainly
 * what became of it, so whatever is lost on the way, pressing again pays for nothing twice.
 * It also outlives a page that is loaded again.
 */
export interface DonationIds {
  readonly idOf: (gift: DonationName) => string;
  /** The server has answered: the next gift like it is another one. */
  readonly settle: (gift: DonationName) => void;
}

const keyOf = ({ userId, cupId, amount }: DonationName): string => `domino-poker-donation:${userId}:${cupId}:${amount}`;

export function donationIds(): DonationIds {
  /** For a browser that keeps nothing. */
  const open = new Map<string, string>();
  return {
    idOf: (gift) => {
      const key = keyOf(gift);
      const id = open.get(key) || readSessionStorage(key) || newUuid();
      open.set(key, id);
      writeSessionStorage(key, id);
      return id;
    },
    settle: (gift) => {
      open.delete(keyOf(gift));
      writeSessionStorage(keyOf(gift), "");
    }
  };
}
