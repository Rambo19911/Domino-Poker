import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AdminAuditService } from "../../src/admin/AdminAuditService.js";
import { BanService } from "../../src/admin/BanService.js";
import type { EmailSender } from "../../src/auth/EmailSender.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";

describe("BanService", () => {
  let storage: SqliteStorage;
  let bans: BanService;
  const now = 1_000_000;

  beforeEach(async () => {
    storage = new SqliteStorage({ filename: ":memory:" });
    bans = new BanService({
      store: storage,
      audit: new AdminAuditService(storage, () => now),
      clock: () => now
    });
    await storage.createUser({
      id: "u-1",
      username: "Alice",
      usernameNorm: "alice",
      email: undefined,
      emailNorm: undefined,
      passwordHash: "scrypt$x",
      avatar: "default",
      createdAt: 1,
      updatedAt: 1
    });
  });

  afterEach(async () => {
    await storage.close();
  });

  it("serializes concurrent banUser so only ONE active ban exists (no duplicates)", async () => {
    const [a, b] = await Promise.all([
      bans.banUser("u-1", { reason: "x", kind: "permanent" }, {}),
      bans.banUser("u-1", { reason: "y", kind: "permanent" }, {})
    ]);
    // Tieši viens "banned", otrs "already_banned" (serializēts; nav dublēta aktīva bana).
    expect([a, b].sort()).toEqual(["already_banned", "banned"]);
    const active = (await bans.list(50, 0)).filter((ban) => ban.revokedAt === undefined);
    expect(active).toHaveLength(1);
  });

  it("bans also when the mail about it is refused, and writes the player's address into no log", async () => {
    const log = vi.spyOn(console, "error").mockReturnValue(undefined);
    await storage.createUser({ id: "u-2", username: "Bob", usernameNorm: "bob", email: "bob@example.com", emailNorm: "bob@example.com", passwordHash: "scrypt$x", avatar: "default", createdAt: 1, updatedAt: 1 });
    const sendBanNotice = vi.fn().mockRejectedValue(Object.assign(new Error("Resend API error 422: no such address bob@example.com"), { code: "422" }));
    const strict = new BanService({ store: storage, audit: new AdminAuditService(storage, () => now), clock: () => now, emailSender: { sendBanNotice } as unknown as EmailSender });
    expect(await strict.banUser("u-2", { reason: "x", kind: "permanent" }, {})).toBe("banned");
    expect(sendBanNotice).toHaveBeenCalledOnce();
    expect(log.mock.calls.map((words) => words.join(" "))).toEqual(["[ban] ban notice email failed: Error 422"]);
    log.mockRestore();
  });

  it("serializes concurrent banIp so only ONE active ip ban exists", async () => {
    const [a, b] = await Promise.all([
      bans.banIp("9.9.9.9", { reason: "x", kind: "permanent" }, {}),
      bans.banIp("9.9.9.9", { reason: "y", kind: "permanent" }, {})
    ]);
    expect([a, b].sort()).toEqual(["already_banned", "banned"]);
    expect(await bans.isIpBanned("9.9.9.9")).toBeDefined();
    const active = (await bans.list(50, 0)).filter((ban) => ban.revokedAt === undefined);
    expect(active).toHaveLength(1);
  });
});
