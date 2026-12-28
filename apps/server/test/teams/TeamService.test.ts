import { TEAM_CONFIG, TEAM_PRICE } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import type { Founded } from "../../src/storage/TeamStore.js";
import { TeamService, type TeamWish } from "../../src/teams/TeamService.js";
import { querySqlite } from "../storage/querySqlite.js";

/** What is written, and what two at once do to each other, is proved on both databases in `storageContract.ts`. */
describe("TeamService", () => {
  /** The first moment of a day by UTC. */
  const MIDNIGHT = Date.UTC(2027, 0, 1);
  let storage: SqliteStorage;
  let teams: TeamService;
  let now: number;
  let told: [string, number][];
  /** Since when who is here now has been. */
  let here: Map<string, number>;

  beforeEach(async () => {
    storage = new SqliteStorage({ filename: ":memory:" });
    now = MIDNIGHT;
    told = [];
    here = new Map();
    for (const id of ["ann", "bob"]) {
      await storage.createUser({ id, username: id, usernameNorm: id, passwordHash: "h", avatar: "avatar-01", createdAt: 1, updatedAt: 1 });
      await storage.applyLedger({ id, userId: id, delta: TEAM_PRICE + 5, reason: "admin_adjust", ref: id, now: 1 });
    }
    teams = await start();
  });

  const start = () =>
    TeamService.start({
      db: storage, words: { list: () => ["bad"], filter: (text) => text.replaceAll("bad", "****") }, onBalance: (...news) => told.push(news),
      onlineSince: (userId) => here.get(userId), clock: () => now
    });

  afterEach(() => storage.close());

  const found = (who: string, wish: Partial<TeamWish> = {}) => teams.found(who, { pressId: "press", name: "Night Owls", tag: "OWL", crest: "1-1-1-1-2-1-v1", ...wish });
  const rows = (sql: string) => querySqlite(storage, sql);

  it("founds a team as everybody will read it, on the day of the clock, and tells the founder's pages what is left", async () => {
    const answer = await found("ann", { name: "  Night   Owls ", tag: "owl" });
    expect(answer).toEqual({ teamId: expect.any(String), balance: 5, isNew: true });
    expect(rows("SELECT name, tag, crest, closed_through, created_at FROM teams")).toEqual([
      { name: "Night Owls", tag: "OWL", crest: "1-1-1-1-2-1-v1", closed_through: "20261231", created_at: MIDNIGHT }
    ]);
    // The answer was lost: the page sends the press again, and whoever was not told is told now.
    expect(await found("ann")).toEqual({ ...(answer as Founded), isNew: false });
    expect(told).toEqual([["ann", 5], ["ann", 5]]);
  });

  it("a name or a tag that may not be used is refused with its reason, and nothing is taken", async () => {
    expect(await found("ann", { name: "ab" })).toBe("name_too_short");
    expect(await found("ann", { name: "The Bad Ones" })).toBe("name_not_allowed");
    expect(await found("ann", { tag: "OWLET" })).toBe("tag_too_long");
    expect(await found("ann", { tag: "bad" })).toBe("tag_not_allowed");
    expect([rows("SELECT id FROM teams"), told, await storage.getBalance("ann")]).toEqual([[], [], TEAM_PRICE + 5]);
  });

  it("nobody passes for a team that is there: what looks the same is taken", async () => {
    await found("ann", { tag: "COX" });
    expect(await found("bob", { name: "Night-0wIs", tag: "FOX" })).toBe("name_taken");
    // In Cyrillic letters.
    expect(await found("bob", { name: "Foxes", tag: "\u0421\u041e\u0425" })).toBe("tag_taken");
    expect(told).toEqual([["ann", 5]]);
  });

  it("leaves at the time of the clock", async () => {
    const { teamId } = (await found("ann")) as Founded;
    now += 60_000;
    expect(await teams.leave("ann", teamId)).toEqual({ closed: true });
    expect(await teams.leave("ann", teamId)).toBe("not_member");
    expect(rows("SELECT left_at FROM team_departures")).toEqual([{ left_at: MIDNIGHT + 60_000 }]);
  });

  it("asks, answers and lists by the clock", async () => {
    const DAY = 86_400_000;
    const { teamId } = (await found("ann")) as Founded;
    const answer = { leaderId: "ann", teamId, applicantId: "bob" };
    rows(`UPDATE users SET last_seen_at = ${MIDNIGHT} WHERE id = 'ann'`);
    const [{ invite_code: code }] = rows("SELECT invite_code FROM teams") as [{ invite_code: string }];

    now += 60_000;
    expect(await teams.apply("bob", teamId)).toEqual({ isNew: true });
    const waits = async () => [(await teams.applicationsOf("bob")).waiting.length, (await teams.applicants(teamId)).length];
    now += TEAM_CONFIG.requestDays * DAY - 1;
    expect([await waits(), (await teams.toJoin(5)).length]).toEqual([[1, 1], 1]);
    now += 1;
    expect([await waits(), await teams.letIn(answer), await teams.refuse(answer)]).toEqual([[0, 0], "gone", "gone"]);
    now = MIDNIGHT + TEAM_CONFIG.awayDays * DAY;
    expect([await teams.toJoin(5), await teams.byInvite(code)]).toMatchObject([[], { teamId, isAwake: false }]);

    await teams.apply("bob", teamId);
    expect(await teams.cancelApplication("bob", teamId)).toEqual({ isNew: true });
    await teams.apply("bob", teamId);
    expect(await teams.refuse(answer)).toEqual({ isNew: true });
    expect((await teams.applicationsOf("bob")).refusedBy).toEqual([{ teamId, name: "Night Owls" }]);
    await teams.sawRefusal("bob", teamId);
    expect((await teams.applicationsOf("bob")).refusedBy).toEqual([]);

    await teams.apply("bob", teamId);
    expect(await teams.letIn(answer)).toEqual({ isNew: true });
    expect(rows("SELECT joined_at FROM team_members WHERE user_id = 'bob'")).toEqual([{ joined_at: now }]);
  });

  describe("who leads", () => {
    const DAY = 86_400_000;
    let teamId: string;
    const leader = () => (rows("SELECT leader_id FROM teams") as readonly { leader_id: string }[])[0]!.leader_id;
    const seen = (id: string, at: number) => rows(`UPDATE users SET last_seen_at = ${at} WHERE id = '${id}'`);

    /** Ann founds a team, lets Bob in, and is seen a last time; eleven days later Bob is here. */
    beforeEach(async () => {
      ({ teamId } = (await found("ann")) as Founded);
      await teams.apply("bob", teamId);
      await teams.letIn({ leaderId: "ann", teamId, applicantId: "bob" });
      seen("ann", MIDNIGHT);
      now = MIDNIGHT + 11 * DAY;
      seen("bob", now);
      here.set("bob", now);
    });

    it("a server that has just started takes a team from nobody for two minutes: its leader may be coming back", async () => {
      teams = await start();
      now += 2 * 60_000 - 1;
      expect([await teams.checkLeader(teamId), leader()]).toEqual([{ isNew: false }, "ann"]);
      now += 1;
      expect([await teams.checkLeader(teamId), leader()]).toEqual([{ isNew: true }, "bob"]);
    });

    it("nor for a day, where nobody was seen for one or more before the start: an older release may have run", async () => {
      now += DAY;
      teams = await start();
      seen("bob", now);
      now += DAY - 1;
      expect([await teams.checkLeader(teamId), leader()]).toEqual([{ isNew: false }, "ann"]);
      now += 1;
      expect([await teams.checkLeader(teamId), leader()]).toEqual([{ isNew: true }, "bob"]);
    });

    it("a leader who is here is not away, however long ago that was written down", async () => {
      teams = await start();
      now += 2 * 60_000;
      here.set("ann", MIDNIGHT);
      expect([await teams.checkLeader(teamId), leader()]).toEqual([{ isNew: false }, "ann"]);
    });

    it("a leader who leaves meanwhile is followed at once", async () => {
      teams = await start();
      expect(await teams.leave("ann", teamId)).toEqual({ closed: false });
      expect(leader()).toBe("bob");
    });

    it("is handed over by the leader", async () => {
      expect(await teams.handOver({ leaderId: "bob", teamId, memberId: "bob" })).toBe("not_leader");
      expect(await teams.handOver({ leaderId: "ann", teamId, memberId: "bob" })).toEqual({ isNew: true });
      expect([leader(), rows("SELECT created_at FROM team_messages WHERE kind = 'leader'")]).toEqual(["bob", [{ created_at: now }]]);
    });
  });

  it("a removed member reads the reason without the words the chat masks, and no empty one", async () => {
    const { teamId } = (await found("ann")) as Founded;
    const removed = async (reason: string | null) => {
      await teams.apply("bob", teamId);
      await teams.letIn({ leaderId: "ann", teamId, applicantId: "bob" });
      expect(await teams.remove({ leaderId: "ann", teamId, memberId: "bob", reason })).toEqual({ share: 0 });
      return (rows("SELECT reason, left_at FROM team_departures") as readonly { reason: string | null; left_at: number }[])[0];
    };
    expect(await removed(" You were bad ")).toEqual({ reason: "You were ****", left_at: MIDNIGHT });
    for (const nothing of ["  ", null]) expect((await removed(nothing))!.reason).toBeNull();
  });
});
