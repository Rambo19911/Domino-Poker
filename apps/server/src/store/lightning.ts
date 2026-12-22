import { SEATS, type Seat } from "@domino-poker/core/classic";

import { failureKind } from "../cup/failureKind.js";

/**
 * Who plays with Lightning, the same for every kind of table: asked once as a
 * game starts and kept with it, so an item bought in the middle of a game works
 * from the next one on.
 */

const LIGHTNING_ITEM_ID = "slam.lightning";

/** Which of these accounts own Lightning, worn or not. It always answers: if it cannot be read, nobody does. */
export type LightningOwners = (userIds: readonly string[]) => Promise<ReadonlySet<string>>;

export const NO_OWNERS: ReadonlySet<string> = new Set();

export function lightningOwners(
  listOwned: (userId: string) => Promise<readonly string[]>,
  log: (line: string) => void = (line) => console.error(line)
): LightningOwners {
  return async (userIds) => {
    try {
      const owned = await Promise.all(userIds.map((userId) => listOwned(userId)));
      return new Set(userIds.filter((_userId, index) => owned[index]!.includes(LIGHTNING_ITEM_ID)));
    } catch (error) {
      log(`[lightning] a game starts without it: who owns it could not be read (${failureKind(error)})`);
      return NO_OWNERS;
    }
  };
}

/** Who sits where at a table, seat 0 first: an account, or `undefined` for a bot or a guest, who can own nothing. */
export type SeatedAccounts = readonly (string | undefined)[];

/** The seats of a table that play with Lightning, in order. An account in two seats has one charge a game: its first seat's. */
export function lightningSeats(accounts: SeatedAccounts, owners: ReadonlySet<string>): readonly Seat[] {
  return SEATS.filter((seat) => {
    const userId = accounts[seat];
    return userId !== undefined && owners.has(userId) && accounts.indexOf(userId) === seat;
  });
}

/** The same, asking who owns it now. */
export async function askLightningSeats(accounts: SeatedAccounts, ownersOf: LightningOwners): Promise<readonly Seat[]> {
  return lightningSeats(accounts, await ownersOf(accounts.filter((userId) => userId !== undefined)));
}

/** What Lightning draws from in a room's game. As secret as the game's own seed; replays of the game derive it the same way. */
export function lightningSeed(gameSeed: string): string {
  return `${gameSeed}:lightning`;
}
