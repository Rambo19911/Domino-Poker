import { TEAM_PRICE, type social } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { AdminAuditService } from "../../src/admin/AdminAuditService.js";
import { AdminPlayerGovernanceService } from "../../src/admin/AdminPlayerGovernanceService.js";
import { FriendStore } from "../../src/storage/FriendStore.js";
import { LetterStore } from "../../src/storage/LetterStore.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { TeamChatStore } from "../../src/storage/TeamChatStore.js";
import { TeamStore, type Farewell } from "../../src/storage/TeamStore.js";
import { WalletService } from "../../src/wallet/WalletService.js";

const SECRET_HASH = "scrypt$TOP-SECRET-HASH";

describe("AdminPlayerGovernanceService", () => {
  let storage: SqliteStorage;
  let wallet: WalletService;
  let audit: AdminAuditService;
  const now = 1_000_000;

  beforeEach(async () => {
    storage = new SqliteStorage({ filename: ":memory:" });
    wallet = new WalletService({ coins: storage, clock: () => now });
    audit = new AdminAuditService(storage, () => now);
    await storage.createUser({
      id: "u-1",
      username: "Alice",
      usernameNorm: "alice",
      email: "alice@x.co",
      emailNorm: "alice@x.co",
      passwordHash: SECRET_HASH,
      avatar: "default",
      createdAt: 1,
      updatedAt: 1
    });
  });

  afterEach(async () => {
    await storage.close();
  });

  it("export is an allowlist DTO with NO password hash or token secrets", async () => {
    const svc = new AdminPlayerGovernanceService(storage, wallet, audit, () => now);
    const data = await svc.exportPlayer("u-1");
    expect(data?.account.username).toBe("Alice");
    expect(data?.account.email).toBe("alice@x.co");
    const json = JSON.stringify(data);
    for (const secret of ["passwordHash", "password_hash", SECRET_HASH, "tokenHash", "token_hash"]) {
      expect(json).not.toContain(secret);
    }
    await expect(svc.exportPlayer("ghost")).resolves.toBeUndefined();
  });

  it("deletePlayer: snapshots to audit, scrubs matches, hard-deletes — in order", async () => {
    await storage.applyLedger({ id: "l", userId: "u-1", delta: 5000, reason: "signup", ref: "u-1", now: 1 });
    await storage.saveMatchStarted({
      matchId: "m-1",
      seed: "s",
      numberOfRounds: 7,
      players: [{ seatIndex: 0, corePlayerId: "1", kind: "human", clientId: "c", displayId: "P-1", userId: "u-1" }],
      startedAt: 1
    });
    const svc = new AdminPlayerGovernanceService(storage, wallet, audit, () => now);
    expect(await svc.deletePlayer("u-1", { ip: "1.2.3.4" })).toBe("deleted");
    // Konts pazudis; partija anonimizēta.
    expect(await storage.getUserById("u-1")).toBeUndefined();
    const seat = (await storage.loadUnfinishedMatch("m-1"))!.match.players[0]!;
    expect(seat.userId).toBeUndefined();
    expect(seat.displayId).toBe("P-1");
    // Audit satur player.delete ar PILNU snapshot, BEZ noslēpumiem.
    const entries = await storage.listAdminAudit(10, 0);
    const del = entries.find((e) => e.action === "player.delete");
    expect(del).toBeDefined();
    const diffJson = JSON.stringify(del?.diff);
    expect(diffJson).toContain("Alice"); // snapshot klāt
    for (const secret of ["passwordHash", "password_hash", SECRET_HASH]) {
      expect(diffJson).not.toContain(secret);
    }
    // Atkārtots → not_found.
    expect(await svc.deletePlayer("u-1", {})).toBe("not_found");
  });

  describe("an ask to be friends goes with the account that asked", () => {
    let friends: FriendStore;
    let told: [string, social.ServerMessage][];
    let online: Set<string>;
    let svc: AdminPlayerGovernanceService;

    beforeEach(async () => {
      for (const id of ["bob", "cat", "dan", "eve"]) {
        await storage.createUser({ id, username: id, usernameNorm: id, passwordHash: SECRET_HASH, avatar: "avatar-01", createdAt: 1, updatedAt: 1 });
      }
      friends = new FriendStore(storage);
      told = [];
      online = new Set(["bob", "cat", "dan", "eve"]);
      const hub = { isOnline: (id: string) => online.has(id), toUser: (id: string, message: social.ServerMessage) => void told.push([id, message]) };
      svc = new AdminPlayerGovernanceService(storage, wallet, audit, () => now, undefined, () => hub);
    });
    const alice = async () => {
      const { publicKey } = (await storage.getUserById("u-1"))!;
      return expect.objectContaining({ u: publicKey, name: "Alice" });
    };

    it("whoever has not answered hears how many still wait, so that no dot stays for nobody", async () => {
      await friends.ask("cat", "bob", 1);
      await friends.ask("u-1", "bob", 2);
      await friends.ask("u-1", "cat", 3);
      const player = await alice();
      expect(await svc.deletePlayer("u-1", {})).toBe("deleted");
      expect(told).toEqual([
        ["bob", { type: "SOCIAL_FRIEND", kind: "gone", player, waiting: 1 }],
        ["cat", { type: "SOCIAL_FRIEND", kind: "gone", player, waiting: 0 }]
      ]);
    });

    it("nobody else does: not who is away, has blocked the account, asked it, or is its friend", async () => {
      online.delete("bob");
      await friends.ask("u-1", "bob", 1);
      await friends.block("cat", "u-1", 2);
      await friends.ask("u-1", "cat", 3);
      await friends.ask("dan", "u-1", 4);
      await friends.ask("u-1", "eve", 5);
      await friends.ask("eve", "u-1", 6);
      expect(await svc.deletePlayer("u-1", {})).toBe("deleted");
      expect(told).toEqual([]);
    });

    it("the account is deleted also when the telling fails", async () => {
      await friends.ask("u-1", "bob", 1);
      const hub = { isOnline: () => true, toUser: () => { throw new Error("no line"); } };
      const lines: unknown[] = [];
      const failing = new AdminPlayerGovernanceService(storage, wallet, audit, () => now, undefined, () => hub, () => undefined, () => undefined, (line) => lines.push(line));
      expect(await failing.deletePlayer("u-1", {})).toBe("deleted");
      expect(lines).toHaveLength(1);
    });
  });

  describe("with talks", () => {
    /** What the letters were asked and told, each with whether the account was there. */
    let heard: [what: string, isThere: boolean][];
    const isThere = async (): Promise<boolean> => (await storage.getUserById("u-1")) !== undefined;
    const letters = {
      farewell: async (userId: string) => {
        heard.push([`asked of ${userId}`, await isThere()]);
        return () => void isThere().then((there) => heard.push(["told", there]));
      }
    };
    const service = () => new AdminPlayerGovernanceService(storage, wallet, audit, () => now, undefined, () => undefined, () => undefined, () => letters);
    beforeEach(() => void (heard = []));

    it("asks who has one with the account while it is there, and tells them once it is gone", async () => {
      expect(await service().deletePlayer("u-1", {})).toBe("deleted");
      await expect.poll(() => heard).toEqual([["asked of u-1", true], ["told", false]]);
    });

    it("tells nobody of an account that was not deleted", async () => {
      storage.hardDeleteUser = async () => "in_cup";
      expect([await service().deletePlayer("nobody", {}), await service().deletePlayer("u-1", {})]).toEqual(["not_found", "in_cup"]);
      await new Promise(setImmediate);
      expect(heard).toEqual([["asked of u-1", true]]);
    });
  });

  describe("of a member of a team", () => {
    let teams: TeamStore;
    let teamId: string;
    const presence = { onlineSince: () => undefined, absentSince: () => -Infinity };

    /** Bob leads the team, and Alice has come into it. */
    beforeEach(async () => {
      teams = new TeamStore(storage, presence);
      await storage.createUser({ id: "bob", username: "Bob", usernameNorm: "bob", passwordHash: SECRET_HASH, avatar: "avatar-01", createdAt: 1, updatedAt: 1 });
      await storage.applyLedger({ id: "b", userId: "bob", delta: TEAM_PRICE + 900, reason: "admin_adjust", ref: "b", now: 1 });
      await storage.applyLedger({ id: "a", userId: "u-1", delta: 1_000, reason: "admin_adjust", ref: "a", now: 1 });
      teamId = await teamOf("bob", "Night Owls", "OWL", 2);
      await joinIt(3);
    });
    const teamOf = async (founderId: string, name: string, tag: string, at: number): Promise<string> => {
      const wish = { founderId, pressId: `press ${name}`, crest: "1-1-1-1-2-1-v1", name: { ok: true, text: name, key: name }, tag: { ok: true, text: tag, key: tag } } as const;
      const answer = await teams.found(wish, at);
      if (typeof answer === "string") throw new Error(answer);
      return answer.teamId;
    };
    const joinIt = async (at: number) => {
      expect(await teams.apply("u-1", teamId, at)).toEqual({ isNew: true });
      expect(await teams.letIn({ leaderId: "bob", teamId, applicantId: "u-1" }, at)).toEqual({ isNew: true });
    };
    const deposit = (userId: string, amount: number) => teams.deposit({ userId, teamId, pressId: `${userId} ${amount}`, amount }, 4);
    const give = (memberId: string, amount: number, pressId = "gift") => teams.give({ leaderId: "bob", teamId, pressId, memberId, amount }, 5);

    it("the export names each team with what was moved in it, and not a word anybody wrote; the backup of a deletion holds the same", async () => {
      await deposit("u-1", 300);
      await deposit("u-1", 100);
      await deposit("bob", 700);
      await give("u-1", 60);
      await give("bob", 5, "his own");
      const chat = new TeamChatStore(storage);
      await chat.say({ userId: "u-1", teamId, sentId: "1", text: "secret words" }, 5);
      const asked = await teams.request({ userId: "u-1", teamId, pressId: "ask", amount: 7, reason: "secret reason" }, 5);
      if (typeof asked === "string") throw new Error(asked);
      await teams.decline({ leaderId: "bob", teamId, requestId: asked.requestId, answer: "secret answer" }, 5);
      await storage.runScript((function* () { yield { sql: `INSERT INTO crystal_investments (id, team_id, user_id, amount, created_at) VALUES ('i', @1, 'u-1', 40, 5), ('j', @1, 'bob', 9, 5)`, values: [teamId] }; })(), () => true);
      const svc = new AdminPlayerGovernanceService(storage, wallet, audit, () => now);
      const owls = { name: "Night Owls", tag: "OWL", joinedAt: 3, isLeader: false, deposited: 400, invested: 40, granted: 60, shares: 0 };
      expect((await svc.exportPlayer("u-1"))!.teams).toEqual([owls]);
      expect((await svc.exportPlayer("bob"))!.teams).toEqual([{ ...owls, joinedAt: 2, isLeader: true, deposited: 700, invested: 9, granted: 5 }]);

      // Removed with a share, and now the leader of another team.
      const { share } = (await teams.remove({ leaderId: "bob", teamId, memberId: "u-1", reason: "secret removal" }, 6)) as { share: number };
      expect(share).toBeGreaterThan(0);
      await storage.applyLedger({ id: "more", userId: "u-1", delta: TEAM_PRICE, reason: "admin_adjust", ref: "more", now: 6 });
      await teamOf("u-1", "Foxes", "FOX", 7);
      const both = [{ ...owls, joinedAt: null, shares: share }, { ...owls, name: "Foxes", tag: "FOX", joinedAt: 7, isLeader: true, deposited: 0, invested: 0, granted: 0 }];
      const data = await svc.exportPlayer("u-1");
      expect(data!.teams).toEqual(both);
      expect(await svc.deletePlayer("u-1", {})).toBe("deleted");
      const [backup] = (await storage.listAdminAudit(1, 0)).map(({ diff }) => diff as { snapshot: { teams: unknown } });
      expect(backup!.snapshot.teams).toEqual(both);
      expect(JSON.stringify([data, backup])).not.toContain("secret");
    });

    it("the deletion takes leave of its team as the server does, once and only when the account is gone; without teams it is deleted all the same", async () => {
      const taken: string[] = [];
      const farewellTo = (userId: string): Farewell => {
        taken.push(`of ${userId}`);
        return { ...presence, now: 77, changed: (id) => void taken.push(id === teamId ? "team" : id) };
      };
      const svc = new AdminPlayerGovernanceService(storage, wallet, audit, () => now, undefined, undefined, () => ({ farewellTo }));
      expect(await svc.deletePlayer("u-1", {})).toBe("deleted");
      expect(taken).toEqual(["of u-1", "team"]);
      const lines = (await storage.runScript((function* () { return yield { sql: `SELECT kind, author_id, created_at FROM team_messages ORDER BY seq DESC LIMIT 1`, values: [] }; })(), () => true)) as readonly unknown[];
      expect(lines).toEqual([{ kind: "left", author_id: null, created_at: 77 }]);

      expect(await new AdminPlayerGovernanceService(storage, wallet, audit, () => now).deletePlayer("bob", {})).toBe("deleted");
      expect(await storage.getUserById("bob")).toBeUndefined();
    });
  });

  it("the export has numbers of the letters and of the reports, and not a word anybody wrote; the backup of a deletion holds the same", async () => {
    await storage.createUser({ id: "bob", username: "Bob", usernameNorm: "bob", passwordHash: SECRET_HASH, avatar: "avatar-01", createdAt: 1, updatedAt: 1 });
    const letters = new LetterStore(storage);
    let threadId = "";
    for (const [n, [from, to]] of ([["u-1", "bob"], ["bob", "u-1"], ["u-1", "bob"]] as const).entries()) {
      const written = await letters.write({ from, to, as: "open", sentId: `${n}`, text: `secret words ${n}` }, now);
      if (typeof written === "string") throw new Error(written);
      threadId = written.thread.id;
    }
    await letters.report({ userId: "u-1", threadId }, { reason: "secret reason" }, now);
    const svc = new AdminPlayerGovernanceService(storage, wallet, audit, () => now);
    const sums = { talks: 1, written: 2, reportsMade: 1, reportsOfIt: 0 };
    const data = await svc.exportPlayer("u-1");
    expect(data!.letters).toEqual(sums);
    expect((await svc.exportPlayer("bob"))!.letters).toEqual({ ...sums, written: 1, reportsMade: 0, reportsOfIt: 1 });
    expect(await svc.deletePlayer("u-1", {})).toBe("deleted");
    const [backup] = (await storage.listAdminAudit(1, 0)).map(({ diff }) => diff as { snapshot: { letters: unknown } });
    expect(backup!.snapshot.letters).toEqual(sums);
    expect(JSON.stringify([data, backup])).not.toContain("secret");
  });

  it("aborts the delete (user survives) if the audit snapshot write fails", async () => {
    // Audit, kura record() met → snapshot/backup neizdodas → dzēšana NEturpinās.
    const failingAudit = {
      record: async (): Promise<void> => {
        throw new Error("audit write failed");
      }
    } as unknown as AdminAuditService;
    const svc = new AdminPlayerGovernanceService(storage, wallet, failingAudit, () => now);
    await expect(svc.deletePlayer("u-1", {})).rejects.toThrow();
    // Drošības sargs: konts JOPROJĀM eksistē (snapshot-pirms-destrukcijas).
    expect(await storage.getUserById("u-1")).toBeDefined();
  });
});
