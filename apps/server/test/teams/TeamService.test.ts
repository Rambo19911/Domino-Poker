import { TEAM_CONFIG, TEAM_PRICE, WALLET_LIMIT, type MyTeam } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import type { Founded, Requested } from "../../src/storage/TeamStore.js";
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
  /** The crests that were to be drawn. */
  let prepared: string[];
  /** Who was named as the founder of a team. */
  let founders: string[];
  let isCrystalOn: boolean;
  let arePayoutsOn: boolean;
  /** Since when who is here now has been. */
  let here: Map<string, number>;

  beforeEach(async () => {
    storage = new SqliteStorage({ filename: ":memory:" });
    now = MIDNIGHT;
    told = [];
    prepared = [];
    founders = [];
    arePayoutsOn = true;
    isCrystalOn = true;
    here = new Map();
    for (const id of ["ann", "bob"]) {
      await storage.createUser({ id, username: id, usernameNorm: id, passwordHash: "h", avatar: "avatar-01", createdAt: 1, updatedAt: 1 });
      await storage.applyLedger({ id, userId: id, delta: TEAM_PRICE + 5, reason: "admin_adjust", ref: id, now: 1 });
    }
    teams = await start();
  });

  const start = () =>
    TeamService.start({
      crests: { prepare: async (crest) => void prepared.push(crest) }, db: storage, accounts: storage, words: { list: () => ["bad"], filter: (text) => text.replaceAll("bad", "****") }, onBalance: (...news) => told.push(news), onFounded: (founderId) => founders.push(founderId),
      tell: () => undefined, onlineSince: (userId) => here.get(userId), arePayoutsOn: () => arePayoutsOn, isCrystalOn: () => isCrystalOn, clock: () => now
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
    expect(founders).toEqual(["ann", "ann"]);
  });

  it("has the crest drawn once the team is there and its founder's pages were told, once for a team, and for no other", async () => {
    await found("ann", { crest: "2-8-3-7-4-6-v1" });
    await found("ann", { crest: "3-7-12-4-11-2-v1" });
    expect(await found("bob")).toBe("name_taken");
    expect(prepared).toEqual(["2-8-3-7-4-6-v1"]);
  });

  it("a name or a tag that may not be used is refused with its reason, and nothing is taken", async () => {
    expect(await found("ann", { name: "ab" })).toBe("name_too_short");
    expect(await found("ann", { name: "The Bad Ones" })).toBe("name_not_allowed");
    expect(await found("ann", { tag: "OWLET" })).toBe("tag_too_long");
    expect(await found("ann", { tag: "bad" })).toBe("tag_not_allowed");
    expect([rows("SELECT id FROM teams"), told, founders, await storage.getBalance("ann")]).toEqual([[], [], [], TEAM_PRICE + 5]);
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
    const mine = async <Role extends MyTeam["role"]>(who: string, _role: Role) => (await teams.mine(who)) as Extract<MyTeam, { role: Role }>;
    const waits = async () => [(await mine("bob", "none")).applied.length, (await mine("ann", "leader")).applicants.length];
    const listed = async () => (await teams.list("bob")).teams.length;
    now += TEAM_CONFIG.requestDays * DAY - 1;
    expect([await waits(), await listed()]).toEqual([[1, 1], 1]);
    now += 1;
    expect([await waits(), await teams.letIn(answer), await teams.refuse(answer)]).toEqual([[0, 0], "gone", "gone"]);
    now = MIDNIGHT + TEAM_CONFIG.awayDays * DAY;
    expect([await listed(), await teams.behindLink(code, "bob")]).toMatchObject([0, { team: { teamId, isAwake: false } }]);

    await teams.apply("bob", teamId);
    expect(await teams.cancelApplication("bob", teamId)).toEqual({ isNew: true });
    await teams.apply("bob", teamId);
    expect(await teams.refuse(answer)).toEqual({ isNew: true });
    expect((await mine("bob", "none")).refusedBy).toEqual([{ teamId, name: "Night Owls" }]);
    await teams.sawRefusal("bob", teamId);
    expect((await mine("bob", "none")).refusedBy).toEqual([]);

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

  describe("coins out of the bank", () => {
    let teamId: string;
    const requests = () => rows("SELECT amount, reason, state, granted, answer, created_at, decided_at FROM team_requests ORDER BY created_at");
    const ask = (reason: string, amount = 100) => teams.request({ userId: "bob", teamId, pressId: `${reason} ${amount} ${now}`, amount, reason });
    const asked = async (amount = 100): Promise<string> => ((await ask("The cup", amount)) as Requested).requestId;
    const books = () => [rows("SELECT bank FROM teams"), rows("SELECT COUNT(*) AS movements FROM team_ledger"), rows("SELECT balance FROM coin_balances ORDER BY user_id"), rows("SELECT user_id FROM team_members ORDER BY user_id")];

    /** Bob is in Ann's team, which has 1,000 coins. */
    beforeEach(async () => {
      ({ teamId } = (await found("ann")) as Founded);
      await teams.apply("bob", teamId);
      await teams.letIn({ leaderId: "ann", teamId, applicantId: "bob" });
      rows("UPDATE teams SET bank = 1000");
      told = [];
    });

    it("are asked for with a reason of 1 to 120 characters, without the words the chat masks", async () => {
      const { reasonLength } = TEAM_CONFIG;
      for (const reason of ["", "   ", "x".repeat(reasonLength + 1)]) expect(await ask(reason), `${reason.length}`).toBe("invalid_reason");
      expect(requests()).toEqual([]);
      expect(await ask(" A bad day ")).toEqual({ requestId: expect.any(String), isNew: true });
      expect(requests()).toEqual([{ amount: 100, reason: "A **** day", state: "open", granted: null, answer: null, created_at: MIDNIGHT, decided_at: null }]);
      expect(await ask("The cup")).toBe("one_request");

      // As a player counts them, and without the spaces round them.
      now += TEAM_CONFIG.requestDays * 86_400_000;
      expect(await ask(` ${"\u{1F3C6}".repeat(reasonLength)} `)).toMatchObject({ isNew: true });
    });

    it("the answer has no word the chat masks either, and is none if nothing was written; what is taken back has none", async () => {
      const declined = async (answer: string | null) => {
        now += 1;
        expect(await teams.decline({ leaderId: "ann", teamId, requestId: await asked(), answer })).toEqual({ isNew: true });
        return (requests().at(-1) as { answer: string | null }).answer;
      };
      expect([await declined(" Not for bad games "), await declined("   "), await declined(null)]).toEqual(["Not for **** games", null, null]);
      now += 1;
      const requestId = await asked();
      now += 1;
      expect(await teams.cancelRequest("bob", teamId, requestId)).toEqual({ isNew: true });
      expect(requests().at(-1)).toMatchObject({ state: "cancelled", decided_at: now });
      expect(told).toEqual([]);
    });

    it("the pages of everybody who was paid are told what they have now, and nobody else is", async () => {
      const requestId = await asked();
      const { grant, give } = { grant: { leaderId: "ann", teamId, items: [{ requestId, amount: 60 }] }, give: { leaderId: "ann", teamId, pressId: "each", memberId: null, amount: 5 } };
      const [anns, bobs] = [5, TEAM_PRICE + 5];
      expect(await teams.grant(grant)).toEqual({ isNew: true });
      expect(told).toEqual([["bob", bobs + 60]]);
      expect(await teams.give(give)).toEqual({ isNew: true });
      expect(told.slice(1).sort()).toEqual([["ann", anns + 5], ["bob", bobs + 65]]);
      expect([await teams.grant(grant), await teams.give(give)]).toEqual([{ isNew: false }, { isNew: false }]);

      expect(await teams.give({ ...give, pressId: "much", amount: 500 })).toBe("insufficient_bank");
      expect(await teams.give({ ...give, leaderId: "bob", pressId: "his" })).toBe("not_leader");
      rows("UPDATE teams SET bank = 3000000000");
      expect(await teams.give({ ...give, pressId: "full", memberId: "bob", amount: WALLET_LIMIT })).toEqual({ walletFull: { name: "bob", room: WALLET_LIMIT - bobs - 65 } });
      expect(told).toHaveLength(3);
      expect(rows("SELECT DISTINCT created_at FROM coin_ledger WHERE reason = 'team_grant'")).toEqual([{ created_at: MIDNIGHT }]);
    });

    it("while payouts are switched off nobody gets any, and nobody is removed; everything else goes on", async () => {
      const requestId = await asked();
      const before = books();
      arePayoutsOn = false;
      const grant = () => teams.grant({ leaderId: "ann", teamId, items: [{ requestId, amount: 100 }] });
      const gifts = () => [null, "bob", "ann"].map((memberId) => teams.give({ leaderId: "ann", teamId, pressId: "press", memberId, amount: 1 }));
      const remove = () => teams.remove({ leaderId: "ann", teamId, memberId: "bob", reason: null });
      expect([await grant(), ...(await Promise.all(gifts())), await remove()]).toEqual(Array(5).fill("switched_off"));
      expect([books(), told, requests()]).toEqual([before, [], [expect.objectContaining({ state: "open" })]]);

      expect(await teams.cancelRequest("bob", teamId, requestId)).toEqual({ isNew: true });
      now += 1;
      expect(await teams.decline({ leaderId: "ann", teamId, requestId: await asked(7), answer: null })).toEqual({ isNew: true });
      expect(await teams.handOver({ leaderId: "ann", teamId, memberId: "bob" })).toEqual({ isNew: true });
      expect(await teams.handOver({ leaderId: "bob", teamId, memberId: "ann" })).toEqual({ isNew: true });

      arePayoutsOn = true;
      expect(await gifts()[0]).toEqual({ isNew: true });
      expect(await remove()).toEqual({ share: 0 });
    });
  });

  it("is disbanded, saved and taken back by the clock, and a saved team's bank waits also while payouts are on", async () => {
    const WEEK = TEAM_CONFIG.disbandDays * 86_400_000;
    const { teamId } = (await found("ann")) as Founded;
    await teams.apply("bob", teamId);
    await teams.letIn({ leaderId: "ann", teamId, applicantId: "bob" });
    rows("UPDATE teams SET bank = 100");
    const give = () => teams.give({ leaderId: "bob", teamId, pressId: `${now}`, memberId: "bob", amount: 1 });

    expect(await teams.disband("ann", teamId)).toEqual({ isNew: true });
    now += WEEK;
    expect([await teams.callOff("ann", teamId), await teams.keep("bob", teamId)]).toEqual(["too_late", "too_late"]);
    now -= 1;
    expect(await teams.callOff("ann", teamId)).toEqual({ isNew: true });

    expect(await teams.disband("ann", teamId)).toEqual({ isNew: true });
    // Neither of them moves a coin of the bank, so the switch does not hold them.
    arePayoutsOn = false;
    now += WEEK - 1;
    expect([await teams.keep("ann", teamId), await teams.keep("bob", teamId)]).toEqual(["not_yours", { isNew: true }]);
    expect(rows("SELECT leader_id, payouts_from FROM teams")).toEqual([{ leader_id: "bob", payouts_from: now + 1 }]);
    arePayoutsOn = true;
    expect(await give()).toBe("payouts_wait");
    now += 1;
    expect(await give()).toEqual({ isNew: true });
  });

  describe("coins for the bank", () => {
    const DAY = 86_400_000;
    const { trustDays, trustGames } = TEAM_CONFIG;
    let teamId: string;
    const play = async (who: string, games: number, mode: "mp" | "sp" = "mp") => {
      const against = mode === "sp" ? { difficulty: "hard" as const, durationMs: 600_000 } : {};
      for (let n = 0; n < games; n += 1) {
        await storage.recordGameResult({ id: `${who} ${mode} ${n}`, userId: who, mode, placement: 4, roundCount: 7, bidMet: 7, bidExceeded: 0, bidMissed: 0, completedAt: MIDNIGHT, ...against });
      }
    };
    const deposit = (userId: string, amount: number, pressId = "press") => teams.deposit({ userId, teamId, pressId, amount });
    const invest = (userId: string, amount: number, pressId = "press") => teams.invest({ userId, teamId, pressId, amount });

    /** Bob is in Ann's team, on the first day of his account. */
    beforeEach(async () => {
      ({ teamId } = (await found("ann")) as Founded);
      await teams.apply("bob", teamId);
      await teams.letIn({ leaderId: "ann", teamId, applicantId: "bob" });
      rows(`UPDATE users SET created_at = ${MIDNIGHT}`);
      told = [];
    });

    it("wait until the account has its days and its games, and until then the answer says how far it is", async () => {
      const notReady = (days: number, games: number) => ({ notReady: { days: { done: days, needed: trustDays }, games: { done: games, needed: trustGames } } });
      await play("bob", 50, "sp");
      expect(await deposit("bob", 5)).toEqual(notReady(0, 0));
      await play("bob", trustGames - 1);
      now += trustDays * DAY - 1;
      expect(await deposit("bob", 5)).toEqual(notReady(trustDays - 1, trustGames - 1));
      now += 1;
      expect(await deposit("bob", 5)).toEqual(notReady(trustDays, trustGames - 1));
      // Days alone are not enough, nor are games alone.
      await play("ann", trustGames + 5);
      now -= 1;
      expect(await deposit("ann", 5)).toEqual(notReady(trustDays - 1, trustGames));
      expect([told, await storage.getBalance("bob"), rows("SELECT bank FROM teams"), await teams.history("bob")]).toEqual([[], TEAM_PRICE + 5, [{ bank: 0 }], { rows: [], next: null }]);

      now += 9 * DAY;
      expect(await teams.trustOf("ann")).toEqual({ days: { done: trustDays, needed: trustDays }, games: { done: trustGames, needed: trustGames } });
      expect(await deposit("ann", 5)).toEqual({ balance: 0, isNew: true });
      expect([await deposit("nobody", 5), await teams.trustOf("nobody")]).toEqual(["gone", "gone"]);
    });

    it("and those for the crystal wait for the same, are written down at the time of the clock, and their player's pages are told what is left", async () => {
      const crystal = () => rows("SELECT invested FROM teams");
      expect(await invest("bob", 5)).toEqual(await deposit("bob", 5));
      expect(await invest("bob", 5)).toHaveProperty("notReady");
      now += trustDays * DAY;
      await play("bob", trustGames - 1);
      expect(await invest("bob", 5)).toEqual({ notReady: { days: { done: trustDays, needed: trustDays }, games: { done: trustGames - 1, needed: trustGames } } });
      expect([await invest("nobody", 5), told, crystal()]).toEqual(["gone", [], [{ invested: 0 }]]);

      await play("bob", trustGames);
      expect(await invest("bob", 9)).toEqual({ amount: 9, balance: TEAM_PRICE - 4, isNew: true });
      expect(await invest("bob", 9)).toEqual({ amount: 9, balance: TEAM_PRICE - 4, isNew: false });
      expect(await invest("bob", TEAM_PRICE, "too much")).toBe("insufficient_coins");
      expect(told).toEqual([["bob", TEAM_PRICE - 4], ["bob", TEAM_PRICE - 4]]);
      expect([crystal(), rows("SELECT user_id, amount, created_at FROM crystal_investments")]).toEqual([[{ invested: 9 }], [{ user_id: "bob", amount: 9, created_at: now }]]);

      isCrystalOn = false;
      for (const who of ["bob", "ann", "nobody"]) expect(await invest(who, 1, "off")).toBe("switched_off");
      expect([told.length, crystal()]).toEqual([2, [{ invested: 9 }]]);
      isCrystalOn = true;
      expect(await invest("bob", 1, "off")).toMatchObject({ isNew: true });
    });

    it("and those the crystal pays are there before a member's deed is done, unless it is switched off", async () => {
      rows("UPDATE teams SET invested = 96000000, played_days = 90, level = 10");
      for (const isOn of [false, true]) {
        await play("bob", 1);
        now += DAY;
        isCrystalOn = isOn;
        await teams.leave("bob", teamId);
        expect(rows("SELECT bank FROM teams")).toEqual([{ bank: isOn ? 149_500 : 0 }]);
        rows(`INSERT INTO team_members (user_id, team_id, joined_at) VALUES ('bob', '${teamId}', 1)`);
      }
    });

    it("are in the books at the time of the clock, and the pages of whoever has other coins than before are told, nobody else's", async () => {
      now += trustDays * DAY;
      for (const who of ["ann", "bob"]) await play(who, trustGames);
      expect(await deposit("bob", 9)).toEqual({ balance: TEAM_PRICE - 4, isNew: true });
      expect(await deposit("bob", 9)).toEqual({ balance: TEAM_PRICE - 4, isNew: false });
      expect(await deposit("bob", TEAM_PRICE, "too much")).toBe("insufficient_coins");
      // The answer to the first press may have been lost.
      expect(told).toEqual([["bob", TEAM_PRICE - 4], ["bob", TEAM_PRICE - 4]]);
      now += 1;
      await deposit("ann", 1);
      expect(await teams.history("ann")).toMatchObject({ rows: [{ at: now, delta: 1, balance: 10 }, { at: now - 1, delta: 9, balance: 9 }] });
      expect(await teams.history("ann", now)).toMatchObject({ rows: [{ delta: 9 }], next: null });

      told = [];
      // Half of ten. The leader is not told what Bob has.
      expect(await teams.remove({ leaderId: "ann", teamId, memberId: "bob", reason: null })).toEqual({ share: 5 });
      expect([told, await storage.getBalance("bob")]).toEqual([[["bob", TEAM_PRICE + 1]], TEAM_PRICE + 1]);

      await teams.apply("bob", teamId);
      await teams.letIn({ leaderId: "ann", teamId, applicantId: "bob" });
      expect(await teams.remove({ leaderId: "ann", teamId, memberId: "bob", reason: null })).toEqual({ share: 0 });
      expect(told).toHaveLength(1);
    });
  });
});
