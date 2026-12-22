import { cup } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { askLightningSeats, lightningOwners, lightningSeed } from "../../src/store/lightning.js";
import { StoreService } from "../../src/store/StoreService.js";
import { WalletService } from "../../src/wallet/WalletService.js";

describe("who plays with Lightning", () => {
  let storage: SqliteStorage;
  let ids = 0;
  const lines: string[] = [];

  beforeEach(async () => {
    lines.length = 0;
    storage = new SqliteStorage({ filename: ":memory:" });
    for (const id of ["ann", "ben", "cid"]) {
      await storage.createUser({ id, username: id, usernameNorm: id, passwordHash: "x", avatar: "avatar-01", createdAt: 1, updatedAt: 1 });
    }
  });

  afterEach(() => storage.close());

  const wallet = () => new WalletService({ coins: storage, clock: () => 1, createId: () => `id-${(ids += 1)}` });
  const owners = () => {
    const store = new StoreService(wallet());
    return lightningOwners((userId) => store.listOwned(userId), (line) => lines.push(line));
  };

  /** What a purchase leaves in the ledger; the item itself is not for sale yet. */
  const bought = async (userId: string, itemId: string) => {
    await wallet().grantSignupBonus(userId);
    expect(await wallet().purchaseItem(userId, itemId, 1, "store_purchase")).toMatchObject({ ok: true });
  };

  it("the accounts that bought it, by their seats in order; wearing it is not asked for", async () => {
    await bought("ben", "slam.lightning");
    await bought("cid", "slam.lightning");
    await bought("ann", "slam.other");

    expect(await askLightningSeats(["cid", "ann", undefined, "ben"], owners())).toEqual([0, 3]);
    expect(lines).toEqual([]);
  });

  it("one charge for an account: in two seats at one table, it plays with it in the first", async () => {
    await bought("ann", "slam.lightning");
    await bought("ben", "slam.lightning");

    expect(await askLightningSeats(["cid", "ann", "ben", "ann"], owners())).toEqual([1, 2]);
  });

  it("nobody, if it cannot be read of one of them: the game starts without it, and the log says so without what the error held", async () => {
    const failing = lightningOwners(
      async (userId) => {
        if (userId === "ben") throw new Error("row (ben, secret)");
        return ["slam.lightning"];
      },
      (line) => lines.push(line)
    );

    expect(await askLightningSeats(["ann", "ben", undefined, undefined], failing)).toEqual([]);
    expect(lines).toEqual(["[lightning] a game starts without it: who owns it could not be read (Error)"]);
  });

  it("the seed is the game's own with a word after it; at a cup table the cup's, the stage and the table", () => {
    expect(lightningSeed("abc")).toBe("abc:lightning");
    expect(cup.lightningSeed(Uint8Array.from({ length: 32 }, () => 0xab), 1, 3)).toBe(`${"ab".repeat(32)}:1:3:lightning`);
  });
});
