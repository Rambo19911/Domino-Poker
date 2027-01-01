import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { AdminAuditService } from "../../src/admin/AdminAuditService.js";
import { DeletionTellsTalks } from "../../src/letters/DeletionTellsTalks.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { WalletService } from "../../src/wallet/WalletService.js";

/** An account is deleted in the admin panel, and the letters are asked before and told after. */
describe("the deletion of an account with talks", () => {
  let storage: SqliteStorage;
  /** What the letters were asked and told, each with whether the account was there. */
  let heard: [what: string, isThere: boolean][];
  const isThere = async (): Promise<boolean> => (await storage.getUserById("ann")) !== undefined;

  beforeEach(async () => {
    storage = new SqliteStorage({ filename: ":memory:" });
    await storage.createUser({ id: "ann", username: "Ann", usernameNorm: "ann", passwordHash: "x", avatar: "avatar-01", createdAt: 1, updatedAt: 1 });
    heard = [];
  });
  afterEach(() => storage.close());

  const service = (letters: ConstructorParameters<typeof DeletionTellsTalks>[0]) =>
    new DeletionTellsTalks(letters, storage, new WalletService({ coins: storage, clock: () => 1 }), new AdminAuditService(storage, () => 1), () => 1);
  const listening = {
    farewell: async (userId: string) => {
      heard.push([`asked of ${userId}`, await isThere()]);
      return () => void isThere().then((there) => heard.push(["told", there]));
    }
  };

  it("asks who has a talk with it while it is there, and tells them once it is gone", async () => {
    expect(await service(() => listening).deletePlayer("ann", {})).toBe("deleted");
    await expect.poll(() => heard).toEqual([["asked of ann", true], ["told", false]]);
  });

  it("tells nobody of an account that was not deleted", async () => {
    expect(await service(() => listening).deletePlayer("ben", {})).toBe("not_found");
    await new Promise(setImmediate);
    expect(heard).toEqual([["asked of ben", true]]);
  });

  it("goes on without letters", async () => {
    expect(await service(() => undefined).deletePlayer("ann", {})).toBe("deleted");
    expect(await isThere()).toBe(false);
  });
});
