import type { Spend, SpendResult } from "../../src/storage/CoinStore.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { WalletService } from "../../src/wallet/WalletService.js";

/** The uuid the tests' `n`th gift is known by. */
export const giftUuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** What an account starts with. */
export const PURSE_START = 5_000;

/** Real wallets in memory, one for each account named, and a fault or a wait before a payment where a test needs one. */
export async function openPurses(names: readonly string[]) {
  const storage = new SqliteStorage({ filename: ":memory:" });
  const wallet = new WalletService({ coins: storage, clock: () => purses.clock() });
  const purses = {
    /** The wallets' clock: a test sets it to its world's. */
    clock: (): number => 0,
    /** Awaited before each payment; a rejection is the wallet's. */
    before: async (): Promise<void> => undefined,
    spend: async (userId: string, spend: Spend): Promise<SpendResult> => {
      await purses.before();
      return wallet.spend(userId, spend);
    },
    /** The balance of each account, in the order they were named. */
    balances: (): Promise<number[]> => Promise.all(names.map((name) => wallet.getBalance(name)))
  };
  for (const id of names) {
    await storage.createUser({ id, username: id, usernameNorm: id, passwordHash: "x", avatar: "avatar-01", createdAt: 1, updatedAt: 1 });
    await wallet.getBalance(id);
  }
  return purses;
}
