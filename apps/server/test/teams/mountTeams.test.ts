import { crestCode, PLAIN_CREST, TEAM_CONFIG, TEAM_PRICE, type social } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { startWakeLoop } from "../../src/cup/wakeLoop.js";
import type { ScriptRunner } from "../../src/storage/script.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import type { Founded } from "../../src/storage/TeamStore.js";
import { VerdictStore } from "../../src/storage/VerdictStore.js";
import { mountTeams, type MountTeamsOptions, type TeamsModule } from "../../src/teams/mountTeams.js";
import { WornCrests } from "../../src/teams/WornCrests.js";
import { querySqlite } from "../storage/querySqlite.js";

/** What each deed of the loop does, and what two servers do to each other, is proved on both databases in `storageContract.ts`. */
describe("the loop of Teams", () => {
  const [MINUTE, HOUR, DAY] = [60_000, 3_600_000, 86_400_000];
  /** The first moment of a day by UTC. */
  const MIDNIGHT = Date.UTC(2027, 0, 1);
  let storage: SqliteStorage;
  let module: TeamsModule | undefined;
  let now: number;
  let log: string[];
  let told: [string, number][];
  let arePayoutsOn: boolean;
  let isCrystalOn: boolean;
  /** What was drawn. */
  let drawn: string[];
  let canDraw: boolean;
  let here: Map<string, number>;
  /** What the pages of those who are here were told, and whose circles are not as they were. */
  let heard: [string, social.ServerMessage][];
  let circles: string[];
  /** What the loop does in a round, as the server runs it: at the start, and then once in `everyMs`. */
  let round: () => Promise<void>;
  let everyMs: number;

  beforeEach(async () => {
    storage = new SqliteStorage({ filename: ":memory:" });
    now = MIDNIGHT + 9 * HOUR;
    log = [];
    told = [];
    drawn = [];
    canDraw = true;
    [arePayoutsOn, isCrystalOn] = [true, true];
    here = new Map();
    heard = [];
    circles = [];
    for (const id of ["ann", "bob", "cat"]) {
      await storage.createUser({ id, username: id, usernameNorm: id, passwordHash: "h", avatar: "avatar-01", createdAt: 1, updatedAt: 1 });
      await storage.applyLedger({ id, userId: id, delta: TEAM_PRICE + 5, reason: "admin_adjust", ref: id, now: 1 });
      seen(id, now);
    }
  });
  afterEach(async () => {
    await module?.stop();
    module = undefined;
    storage.close();
  });

  const rows = (sql: string) => querySqlite(storage, sql);
  const seen = (id: string, at: number) => rows(`UPDATE users SET last_seen_at = ${at} WHERE id = '${id}'`);
  /** A server starts and does its first round. */
  const start = async (change: Partial<MountTeamsOptions> = {}): Promise<TeamsModule> => {
    await module?.stop();
    let first: Promise<void> | undefined;
    module = await mountTeams({
      db: storage, pictures: storage, accounts: storage, words: { list: () => [], filter: (text) => text }, onBalance: (...news) => told.push(news), onFounded: () => undefined, arePayoutsOn: () => arePayoutsOn, isCrystalOn: () => isCrystalOn,
      hub: { onlineSince: (userId) => here.get(userId), isOnline: (userId) => here.has(userId), toUser: (...news) => heard.push(news), circleChanged: (userId) => circles.push(userId) }, clock: () => now, log: (line) => log.push(line),
      worn: new WornCrests({ db: storage, isOn: () => true, onChange: () => undefined, clock: () => 1 }),
      draw: async (design) => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        drawn.push(crestCode(design));
        if (!canDraw) throw new Error("secret words");
        return { 96: Uint8Array.of(1), 256: Uint8Array.of(2), 1024: Uint8Array.of(3) };
      },
      startLoop: (wake, intervalMs) => {
        [round, everyMs] = [wake, intervalMs];
        first = wake();
        return { kick: () => undefined, stop: async () => first };
      },
      ...change
    });
    await first;
    return module;
  };
  const roundAt = async (at: number): Promise<void> => {
    now = at;
    await round();
  };
  const found = async (founderId: string): Promise<string> => {
    const answer = await module!.service.found(founderId, { pressId: "press", name: `Of ${founderId}`, tag: founderId, crest: "1-1-1-1-2-1-v1" });
    return (answer as Founded).teamId;
  };
  let games = 0;
  const play = async (userId: string, at: number): Promise<void> => {
    games += 1;
    await storage.recordGameResult({ id: `${games}`, userId, mode: "mp", placement: 4, roundCount: 1, bidMet: 1, bidExceeded: 0, bidMissed: 0, completedAt: at });
  };
  const days = () => (rows("SELECT day, active FROM team_days ORDER BY day, team_id") as readonly { day: string; active: number }[]).map(({ day, active }) => `${day}: ${active}`);
  const leaderOf = (teamId: string) => (rows(`SELECT leader_id FROM teams WHERE id = '${teamId}'`) as readonly { leader_id: string }[])[0]!.leader_id;
  /** Without asking anybody. */
  const put = (teamId: string, userId: string) => rows(`INSERT INTO team_members (user_id, team_id, joined_at) VALUES ('${userId}', '${teamId}', ${now})`);

  it("runs once a minute, and closes a day two minutes after its end: the last results are written a moment late", async () => {
    await start();
    expect(everyMs).toBe(MINUTE);
    await found("ann");
    await roundAt(MIDNIGHT + DAY + 2 * MINUTE - 1);
    expect(days()).toEqual([]);
    await play("ann", MIDNIGHT + DAY - 1);
    await roundAt(MIDNIGHT + DAY + 2 * MINUTE);
    expect(days()).toEqual(["20270101: 1"]);
    await roundAt(MIDNIGHT + DAY + 3 * MINUTE);
    expect([days(), log]).toEqual([["20270101: 1"], []]);
  });

  it("stops once the look that is being read is read, and begins no other: the database is closed after that", async () => {
    let areTeamsOn = true;
    let read: (() => void) | undefined;
    const told: string[] = [];
    const isRead = (userId: string): unknown => areTeamsOn || new Promise<void>((resolve) => void (told.push(userId), (read = resolve)));
    const worn = new WornCrests({ db: storage, isOn: () => areTeamsOn, onChange: isRead, clock: () => 1 });
    await start({ worn });
    const teamId = await found("ann");
    ["bob", "cat"].forEach((userId) => put(teamId, userId));
    await worn.look();

    // All three have to be told, one after another, and then all are looked at again.
    areTeamsOn = false;
    void worn.switched();
    void worn.look();
    await expect.poll(() => told.length).toBe(1);
    let isStopped = false;
    const stopped = module!.stop().then(() => void (isStopped = true));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(isStopped, "while a look is being read").toBe(false);
    const asked = vi.spyOn(storage, "runScript");
    read!();
    await stopped;
    expect([told.length, asked.mock.calls.length]).toEqual([1, 0]);
  });

  it("has the plainest crest drawn from its first start on, and stops only when it is kept", async () => {
    await start();
    await module!.stop();
    expect(rows("SELECT code, created_at FROM team_crests")).toEqual([{ code: PLAIN_CREST, created_at: now }]);
    await start();
    await module!.stop();
    expect(drawn).toEqual([PLAIN_CREST]);
  });

  it("founds a team whose crest can not be drawn, and says in its log what kind of fault it was and no more", async () => {
    canDraw = false;
    await start();
    expect(await module!.service.found("ann", { pressId: "press", name: "Night Owls", tag: "OWL", crest: "3-7-12-4-11-2-v1" })).toMatchObject({ isNew: true });
    expect([drawn, log.length]).toEqual([[PLAIN_CREST, "3-7-12-4-11-2-v1"], 2]);
    expect(log.join()).not.toContain("secret words");
  });

  it("closes the days it was not there for as soon as it starts", async () => {
    await start();
    await found("ann");
    for (const day of [0, 1, 3]) await play("ann", MIDNIGHT + day * DAY + 10 * HOUR);
    now = MIDNIGHT + 4 * DAY;
    await start();
    expect(days()).toEqual(["20270101: 1", "20270102: 1"]);
    await roundAt(now + 2 * MINUTE);
    expect(days()).toEqual(["20270101: 1", "20270102: 1", "20270104: 1"]);
  });

  it("tells the pages of a team that a level has come with its day, also while the crystal is switched off; the day is not paid then", async () => {
    isCrystalOn = false;
    const { waits } = await start();
    const teamId = await found("ann");
    // As it was left when it was switched off: coins for the second level, and one played day short of it.
    rows(`UPDATE teams SET invested = 3000000, played_days = 2, level = 1 WHERE id = '${teamId}'`);
    await play("ann", now);
    here.set("ann", now);
    await waits("ann");
    heard.length = 0;
    for (const at of [MIDNIGHT + DAY + MINUTE, MIDNIGHT + DAY + 2 * MINUTE, MIDNIGHT + DAY + 3 * MINUTE]) await roundAt(at);
    await module!.settled();
    const line = { seq: 2, at: MIDNIGHT + DAY, kind: "level", level: 2 };
    expect(heard).toEqual([["ann", { type: "SOCIAL_TEAM_LINE", line, notice: true, unread: { team: 1, teamRequests: 0 } }]]);
    expect([rows("SELECT level, played_days, invested FROM teams"), rows("SELECT day, active, level, income FROM team_days")]).toEqual([[{ level: 2, played_days: 3, invested: 3_000_000 }], [{ day: "20270101", active: 1, level: 1, income: null }]]);
  });

  it("has the crystal pay for a day as it closes it, and for the days on which it was switched off in the first round after it is on again, also of another server", async () => {
    const { waits } = await start();
    const teamId = await found("ann");
    rows(`UPDATE teams SET invested = 96000000, played_days = 90, level = 10, back_level = 10 WHERE id = '${teamId}'`);
    here.set("ann", now);
    await waits("ann");
    heard.length = 0;
    const paid = () => (rows("SELECT delta FROM team_ledger ORDER BY created_at") as readonly { delta: number }[]).map(({ delta }) => delta);
    const news = async () => {
      await module!.settled();
      return heard.splice(0);
    };
    const bank = ["ann", { type: "SOCIAL_TEAM_CHANGED", what: "bank", applicant: null, unread: { team: 0, teamRequests: 0 } }];
    for (const day of [0, 1, 2]) await play("ann", MIDNIGHT + day * DAY + 10 * HOUR);
    await roundAt(MIDNIGHT + DAY + 2 * MINUTE);
    expect([paid(), await news()]).toEqual([[149_500], [bank]]);
    isCrystalOn = false;
    for (const day of [2, 3]) await roundAt(MIDNIGHT + day * DAY + 2 * MINUTE);
    expect([days(), paid(), await news()]).toEqual([["20270101: 1", "20270102: 1", "20270103: 1"], [149_500], []]);
    isCrystalOn = true;
    await roundAt(now + MINUTE);
    expect([paid(), await news()]).toEqual([[149_500, 149_500, 149_500], [bank]]);
    await start();
    await roundAt(now + MINUTE);
    expect([paid(), log]).toEqual([[149_500, 149_500, 149_500], []]);
  });

  it("gives the members back what a level brings them, when it comes with a day, and in its first round for one an older release has reached: their pages look for the box once it is there", async () => {
    const { waits } = await start();
    const teamId = await found("ann");
    put(teamId, "bob");
    const boxes = () => rows("SELECT user_id, coins FROM parcels ORDER BY user_id, coins");
    const give = (id: string, amount: number) => rows(`INSERT INTO crystal_investments (id, team_id, user_id, amount, created_at) VALUES ('${id} ${amount}', '${teamId}', '${id}', ${amount}, ${now})`);
    // The day that is missing for the fifth level.
    rows(`UPDATE teams SET invested = 96000000, played_days = 20, level = 4 WHERE id = '${teamId}'`);
    give("bob", 400);
    await play("ann", now);
    for (const id of ["ann", "bob"]) {
      here.set(id, now);
      await waits(id);
    }
    heard.length = 0;
    const parcel = (id: string) => [id, { type: "SOCIAL_PARCEL" }];
    const looks = async () => {
      await module!.settled();
      return heard.splice(0).filter(([, { type }]) => type === "SOCIAL_PARCEL");
    };
    await roundAt(MIDNIGHT + DAY + MINUTE);
    expect([boxes(), await looks()]).toEqual([[], []]);
    await roundAt(MIDNIGHT + DAY + 2 * MINUTE);
    expect([boxes(), await looks()]).toEqual([[{ user_id: "bob", coins: 40 }], [parcel("ann"), parcel("bob")]]);
    await roundAt(now + MINUTE);
    expect([boxes().length, await looks()]).toEqual([1, []]);

    // As the older release does it: it writes the level and nothing else.
    await module!.stop();
    give("bob", 700);
    rows(`UPDATE teams SET played_days = 90, level = 10 WHERE id = '${teamId}'`);
    await start();
    expect([boxes(), log]).toEqual([[{ user_id: "bob", coins: 40 }, { user_id: "bob", coins: 70 }], []]);
  });

  describe("who leads", () => {
    let teamId: string;

    /** Ann leads and was seen eleven days ago; Bob was seen now. */
    beforeEach(async () => {
      await start();
      teamId = await found("ann");
      put(teamId, "bob");
      now += 11 * DAY;
      seen("bob", now);
    });

    it("is looked at once when the pause after the start ends, and not before", async () => {
      await start();
      await roundAt(now + 2 * MINUTE - 1);
      expect(leaderOf(teamId)).toBe("ann");
      await roundAt(now + 1);
      expect(leaderOf(teamId)).toBe("bob");
    });

    it("after a day in which nobody was seen it is looked at a day later: an older release may have run", async () => {
      now += DAY;
      await start();
      seen("bob", now);
      await roundAt(now + DAY - 1);
      expect(leaderOf(teamId)).toBe("ann");
      await roundAt(now + 1);
      expect(leaderOf(teamId)).toBe("bob");
    });

    it("is looked at once a day from then on, and knows who is here", async () => {
      await start();
      await roundAt(now + 2 * MINUTE);
      expect(leaderOf(teamId)).toBe("bob");
      // Bob was here all the time, and is away for ten days from this moment on. Nobody looks before the next day.
      now = MIDNIGHT + 25 * DAY;
      here.set("bob", now);
      seen("ann", now);
      await roundAt(now);
      expect(leaderOf(teamId)).toBe("bob");
      here.clear();
      await roundAt(now + DAY - 1);
      expect(leaderOf(teamId)).toBe("bob");
      await roundAt(now + 1);
      expect(leaderOf(teamId)).toBe("ann");
    });

    it("a team that could not be looked at is looked at again in the next round, and only that one", async () => {
      const other = await found("cat");
      await storage.createUser({ id: "dan", username: "dan", usernameNorm: "dan", passwordHash: "h", avatar: "avatar-01", createdAt: 1, updatedAt: 1 });
      put(other, "dan");
      seen("dan", now);
      rows(`CREATE TRIGGER broken BEFORE UPDATE OF leader_id ON teams WHEN OLD.id = '${teamId}' BEGIN SELECT RAISE(ABORT, 'secret words'); END`);
      await start();
      await roundAt(now + 2 * MINUTE);
      expect([leaderOf(teamId), leaderOf(other), log.length]).toEqual(["ann", "dan", 1]);

      rows("DROP TRIGGER broken");
      rows(`UPDATE teams SET leader_id = 'cat' WHERE id = '${other}'`);
      await roundAt(now + MINUTE);
      expect([leaderOf(teamId), leaderOf(other)]).toEqual(["bob", "cat"]);
    });

    const ban = (userId: string) => rows(`INSERT INTO bans (id, user_id, reason, kind, duration_label, created_at, created_by) VALUES ('of ${userId}', '${userId}', 'x', 'permanent', 'x', 1, 'admin')`);
    /** What the chat has told since the team was founded. */
    const told = (id = teamId) => (rows(`SELECT kind FROM team_messages WHERE team_id = '${id}' AND seq > 1 ORDER BY seq`) as readonly { kind: string }[]).map(({ kind }) => kind);

    it("whoever is banned leads no longer from that moment on, also just after a start; the ban of anybody else changes no team", async () => {
      const { banned, settled } = await start();
      for (const id of ["cat", "bob"]) {
        ban(id);
        banned(id);
      }
      await settled();
      expect([leaderOf(teamId), told()]).toEqual(["ann", []]);

      rows("DELETE FROM bans");
      ban("ann");
      banned("ann");
      await settled();
      expect([leaderOf(teamId), told(), log]).toEqual(["bob", ["leader"], []]);
    });

    it("a ban nobody told the teams of, a leader who is gone and a team nobody is in are made good in the first round after a start, and once", async () => {
      const empty = await found("cat");
      rows("DELETE FROM users WHERE id = 'cat'");
      ban("ann");
      await start();
      expect([leaderOf(teamId), told()]).toEqual(["bob", ["leader"]]);
      expect([rows("SELECT id FROM teams WHERE closed_at IS NOT NULL"), told(empty)]).toEqual([[{ id: empty }], []]);

      rows("DELETE FROM users WHERE id = 'bob'");
      await roundAt(now + MINUTE);
      await roundAt(now + MINUTE);
      expect([leaderOf(teamId), told(), log]).toEqual(["ann", ["leader", "leader"], []]);
    });

    it("a ban the database could not look at is made good in the next round, and the log names nobody", async () => {
      let isDown = false;
      const db: ScriptRunner = { runScript: (script, keep) => (isDown ? Promise.reject(new Error("secret words")) : storage.runScript(script, keep)) };
      const { banned, settled } = await start({ db });
      ban("ann");
      isDown = true;
      banned("ann");
      await settled();
      isDown = false;
      expect([leaderOf(teamId), log]).toEqual(["ann", ["[teams] looking who leads the team of somebody who was banned failed (Error)"]]);
      await roundAt(now + 1);
      expect(leaderOf(teamId)).toBe("bob");
    });

    it("a leader who is deleted is followed by whoever is here, by the clock of the server; their circle is looked at anew", async () => {
      const { farewellTo, settled } = await start();
      put(teamId, "cat");
      // Nothing has closed the books of the day in which she played last.
      await play("ann", now);
      now += DAY;
      here.set("cat", now);
      circles.length = 0;
      expect(await storage.hardDeleteUser("ann", farewellTo("ann"))).toBe("deleted");
      await settled();
      expect([leaderOf(teamId), told(), circles]).toEqual(["cat", ["left", "leader"], ["ann"]]);
      expect(rows(`SELECT DISTINCT created_at FROM team_messages WHERE team_id = '${teamId}' AND kind = 'left'`)).toEqual([{ created_at: now }]);
      expect(rows(`SELECT closed_through, played_days FROM teams WHERE id = '${teamId}'`)).toEqual([{ closed_through: "20270112", played_days: 1 }]);
    });
  });

  it("writes down that a request is over, and an application nobody answered, and tells whose they are", async () => {
    const { service } = await start();
    const teamId = await found("ann");
    put(teamId, "bob");
    await service.request({ userId: "bob", teamId, pressId: "press", amount: 5, reason: "The cup" });
    await service.apply("cat", teamId);
    const waits = () => [rows("SELECT state, decided_at FROM team_requests"), rows("SELECT user_id, refused_at FROM team_applications")];
    here.set("cat", now);
    const over = now + TEAM_CONFIG.requestDays * DAY;
    await roundAt(over - 1);
    expect(waits()).toEqual([[{ state: "open", decided_at: null }], [{ user_id: "cat", refused_at: null }]]);
    heard.length = 0;
    await roundAt(over);
    expect(waits()).toEqual([[{ state: "expired", decided_at: over }], [{ user_id: "cat", refused_at: over }]]);
    await module!.settled();
    expect(heard).toEqual([["cat", { type: "SOCIAL_TEAM_CHANGED", what: "self", applicant: null, unread: { team: 0, teamRequests: 0 } }]]);
    heard.length = 0;
    await roundAt(over + MINUTE);
    await module!.settled();
    expect(heard).toEqual([]);
  });

  describe("what was said long ago", () => {
    let teamId: string;
    const say = (id: string, at: number, keep = 0) => {
      rows(`UPDATE teams SET last_seq = last_seq + 1 WHERE id = '${id}'`);
      rows(`INSERT INTO team_messages (team_id, seq, kind, author_id, text, keep, created_at) SELECT id, last_seq, 'text', leader_id, 'secret words', ${keep}, ${at} FROM teams WHERE id = '${id}'`);
    };
    const texts = () => (rows("SELECT team_id, created_at FROM team_messages WHERE kind = 'text' ORDER BY created_at") as readonly { team_id: string; created_at: number }[]).map((line) => [line.team_id === teamId ? "ann" : "cat", line.created_at]);

    beforeEach(async () => {
      await start();
      teamId = await found("ann");
    });

    it("is gone after 90 days, also where nobody writes and in a closed team; what is kept for good stays", async () => {
      const others = await found("cat");
      const said = now;
      say(teamId, said);
      say(teamId, said + 1, 1);
      say(others, said);
      say(others, said + 40 * DAY);
      await module!.service.leave("cat", others);
      now = said + 91 * DAY;
      await start();
      expect(texts()).toEqual([["ann", said + 1], ["cat", said + 40 * DAY]]);
      expect(log).toEqual([]);
    });

    it("is looked for once a day, whatever is switched off", async () => {
      arePayoutsOn = false;
      say(teamId, now - 90 * DAY);
      await roundAt(now + MINUTE);
      expect(texts()).toHaveLength(1);
      await roundAt(MIDNIGHT + DAY);
      expect(texts()).toEqual([]);
      say(teamId, now - 90 * DAY);
      await roundAt(now + 23 * HOUR);
      expect(texts()).toHaveLength(1);
    });

    it("that could not be taken away holds up no other team, is tried again in the next round, and is in no log", async () => {
      const others = await found("cat");
      for (const id of [teamId, others]) say(id, now - 90 * DAY);
      rows(`CREATE TRIGGER broken BEFORE DELETE ON team_messages WHEN OLD.team_id = '${teamId}' BEGIN SELECT RAISE(ABORT, 'secret words'); END`);
      await roundAt(MIDNIGHT + DAY);
      expect(texts()).toEqual([["ann", expect.any(Number)]]);
      expect(log).toEqual(["[teams] forgetting old lines failed (1 x, Error ERR_SQLITE_ERROR), and is tried again in the next round"]);
      rows("DROP TRIGGER broken");
      await roundAt(now + MINUTE);
      expect([texts(), log.length]).toEqual([[], 1]);
    });
  });

  describe("the week of the table of teams", () => {
    /** Friday, 2027-01-01, is in the week of the 28th. */
    const [WEEK, NEXT_WEEK, MONDAY] = ["20261228", "20270104", MIDNIGHT + 3 * DAY];
    const kept = () => (rows("SELECT week, user_id FROM team_week_members ORDER BY week, user_id") as readonly { week: string; user_id: string }[]).map(({ week, user_id }) => `${week} ${user_id}`);

    it("gets the teams there are when a server starts that finds none in it, and no other until Monday", async () => {
      await start();
      await found("ann");
      expect(kept()).toEqual([]);
      await start();
      expect(kept()).toEqual([`${WEEK} ann`]);
      await found("bob");
      await roundAt(now + DAY);
      await start();
      expect(kept()).toEqual([`${WEEK} ann`]);
      await roundAt(MONDAY + 2 * MINUTE - 1);
      expect(kept()).toEqual([`${WEEK} ann`]);
      await roundAt(MONDAY + 2 * MINUTE);
      await roundAt(now + DAY);
      expect([kept(), log]).toEqual([[`${WEEK} ann`, `${NEXT_WEEK} ann`, `${NEXT_WEEK} bob`], []]);
    });

    it("gets them in the next round when that failed, and once for all: a later round looks no more", async () => {
      await start();
      await found("ann");
      rows("CREATE TRIGGER broken BEFORE INSERT ON team_week_members BEGIN SELECT RAISE(ABORT, 'secret words'); END");
      await start();
      expect([kept(), rows("SELECT * FROM team_weeks"), log]).toEqual([[], [], ["[teams] giving the week its teams failed (1 x, Error ERR_SQLITE_ERROR), and is tried again in the next round"]]);
      rows("DROP TRIGGER broken");
      await roundAt(now + MINUTE);
      expect(kept()).toEqual([`${WEEK} ann`]);
      rows("DELETE FROM team_week_members");
      rows("DELETE FROM team_weeks");
      await roundAt(now + MINUTE);
      expect(kept()).toEqual([]);
    });

    it("is there after a server that stood still over Monday, with who was in the teams then", async () => {
      await start();
      put(await found("ann"), "cat");
      now = MONDAY + 9 * HOUR;
      await start();
      expect(kept()).toEqual([`${NEXT_WEEK} ann`, `${NEXT_WEEK} cat`]);
    });
  });

  describe("what the Match Analyst found long ago", () => {
    const keep = (matchId: string, finishedAt: number) =>
      new VerdictStore(storage).saveVerdict({ matchId, userId: "ann", finishedAt, leagueDay: null }, 1, { rounds: 7, lost: 20, findings: { bids: [], moves: [] } }, finishedAt);
    /** The games whose findings are still there. */
    const kept = () => (rows("SELECT match_id FROM match_verdicts WHERE findings IS NOT NULL ORDER BY match_id") as readonly { match_id: string }[]).map(({ match_id: id }) => id);

    it("is gone 30 days after its game, whatever is switched off, and its numbers stay", async () => {
      [arePayoutsOn, isCrystalOn] = [false, false];
      await keep("new", now - 30 * DAY);
      await keep("old", now - 30 * DAY - 1);
      await start();
      expect(kept()).toEqual(["new"]);
      expect(rows("SELECT SUM(lost) AS lost FROM match_verdicts")).toEqual([{ lost: 40 }]);
      expect(log).toEqual([]);
    });

    it("is looked for once a day, and again in the next round when that failed", async () => {
      await start();
      await keep("old", now - 31 * DAY);
      await roundAt(now + MINUTE);
      expect(kept()).toEqual(["old"]);
      rows("CREATE TRIGGER broken BEFORE UPDATE ON match_verdicts BEGIN SELECT RAISE(ABORT, 'secret words'); END");
      await roundAt(MIDNIGHT + DAY);
      expect([kept(), log]).toEqual([["old"], ["[teams] forgetting old findings of the Analyst failed (1 x, Error ERR_SQLITE_ERROR), and is tried again in the next round"]]);
      rows("DROP TRIGGER broken");
      await roundAt(now + MINUTE);
      expect(kept()).toEqual([]);
    });
  });

  describe("a team that is disbanded", () => {
    let teamId: string;
    let day: number;
    const ends = () => rows("SELECT closed_at FROM teams WHERE closed_at IS NOT NULL ORDER BY closed_at");
    const disband = async (leaderId: string, id: string) => expect(await module!.service.disband(leaderId, id)).toEqual({ isNew: true });

    /** Bob is in Ann's team, which has 1,001 coins; nothing else is due on the day it closes. */
    beforeEach(async () => {
      await start();
      teamId = await found("ann");
      put(teamId, "bob");
      rows("UPDATE teams SET bank = 1001");
      await disband("ann", teamId);
      day = now + TEAM_CONFIG.disbandDays * DAY;
      told = [];
    });

    it("is closed by the first round of its day, with the books of the days before, and the pages of its members are told what they have", async () => {
      await play("bob", day - DAY);
      await roundAt(day - 1);
      expect([ends(), told]).toEqual([[], []]);
      await roundAt(day);
      expect([ends(), days()]).toEqual([[{ closed_at: day }], ["20270107: 1"]]);
      expect([...told].sort()).toEqual([["ann", 505], ["bob", TEAM_PRICE + 505]]);
      await roundAt(day + MINUTE);
      expect([ends().length, told.length, log]).toEqual([1, 2, []]);
    });

    it("whose day went by without a server is closed as soon as one starts", async () => {
      await module!.stop();
      now = day + 5 * DAY;
      await start();
      expect([ends(), told.length]).toEqual([[{ closed_at: now }], 2]);
    });

    it("waits while payouts are switched off, whoever wants to save it, and is closed once they are on again", async () => {
      arePayoutsOn = false;
      await roundAt(day);
      await roundAt(day + 3 * DAY);
      expect([ends(), told, rows("SELECT bank FROM teams"), log]).toEqual([[], [], [{ bank: 1_001 }], []]);
      expect([await module!.service.keep("bob", teamId), await module!.service.callOff("ann", teamId)]).toEqual(["too_late", "too_late"]);
      arePayoutsOn = true;
      await roundAt(now + MINUTE);
      expect([ends(), told.length]).toEqual([[{ closed_at: now }], 2]);
    });

    it("waits while the crystal is switched off: what that owes for the last days is shared with the bank", async () => {
      rows("UPDATE teams SET invested = 96000000, played_days = 90, level = 10");
      isCrystalOn = false;
      for (const id of ["ann", "bob"]) await play(id, day - DAY);
      await roundAt(day);
      await roundAt(day + MINUTE);
      expect([ends(), told, days()]).toEqual([[], [], ["20270107: 2"]]);
      isCrystalOn = true;
      await roundAt(day + 2 * MINUTE);
      expect([ends().length, [...told].sort(), log]).toEqual([1, [["ann", 5 + 85_000], ["bob", TEAM_PRICE + 5 + 85_000]], []]);
    });

    it("payouts that are switched off between two teams hold the second", async () => {
      await disband("cat", await found("cat"));
      const db: ScriptRunner = {
        runScript: async (script, keep) => {
          const answer = await storage.runScript(script, keep);
          if (ends().length > 0) arePayoutsOn = false;
          return answer;
        }
      };
      now = day;
      await start({ db });
      expect(ends()).toHaveLength(1);
      arePayoutsOn = true;
      await start();
      expect(ends()).toHaveLength(2);
    });

    it("that can not be closed holds up no other, and is tried again", async () => {
      await disband("cat", await found("cat"));
      told = [];
      rows(`CREATE TRIGGER broken BEFORE UPDATE OF closed_at ON teams WHEN OLD.id = '${teamId}' BEGIN SELECT RAISE(ABORT, 'secret words'); END`);
      await roundAt(day);
      expect([ends().length, told, await storage.getBalance("ann")]).toEqual([1, [], 5]);
      expect(log).toEqual(["[teams] closing disbanded teams failed (1 x, Error ERR_SQLITE_ERROR), and is tried again in the next round"]);
      rows("DROP TRIGGER broken");
      await roundAt(day + MINUTE);
      expect([ends().length, told.length, log.length]).toEqual([2, 2, 1]);
    });
  });

  it("a team whose books can not be closed holds up no other, and nothing else; it is tried again, and the log names nobody", async () => {
    const { service } = await start();
    const [owls] = [await found("ann"), await found("bob")];
    await service.apply("cat", owls);
    for (const id of ["ann", "bob"]) await play(id, now);
    rows(`CREATE TRIGGER broken BEFORE UPDATE OF closed_through ON teams WHEN OLD.id = '${owls}' BEGIN SELECT RAISE(ABORT, 'secret words'); END`);
    await roundAt(now + 7 * DAY);
    expect([days(), rows("SELECT user_id FROM team_applications WHERE refused_at IS NULL")]).toEqual([["20270101: 1"], []]);
    expect(log).toEqual(["[teams] closing the books of a day failed (1 x, Error ERR_SQLITE_ERROR), and is tried again in the next round"]);

    rows("DROP TRIGGER broken");
    await roundAt(now + MINUTE);
    expect([days(), log.length]).toEqual([["20270101: 1", "20270101: 1"], 1]);
  });

  it("a database that does not answer ends no round with an error, and the next one does all of it", async () => {
    let isDown = false;
    const db: ScriptRunner = { runScript: (script, keep) => (isDown ? Promise.reject(new Error("secret words")) : storage.runScript(script, keep)) };
    await start({ db });
    await found("ann");
    await play("ann", now);
    isDown = true;
    await roundAt(now + DAY);
    expect(days()).toEqual([]);
    expect(log.length).toBeGreaterThan(0);
    expect(log.filter((line) => !line.startsWith("[teams] ") || line.includes("secret"))).toEqual([]);
    isDown = false;
    await roundAt(now + MINUTE);
    expect(days()).toEqual(["20270101: 1"]);
  });

  it("stops after the team it is at: then nothing asks the database any more, and what is left is done after the next start", async () => {
    await start();
    for (const id of ["ann", "bob", "cat"]) {
      await found(id);
      await play(id, now);
    }
    now += DAY;
    const order: string[] = [];
    let asked = 0;
    const db: ScriptRunner = {
      runScript: async (script, keep) => {
        asked += 1;
        // The last sight before the start (twice), whose books are open, and the first team.
        const nth = asked;
        if (nth === 4) void module!.stop().then(() => order.push("stopped"));
        await new Promise((resolve) => setTimeout(resolve, 10));
        order.push(`${nth} answered`);
        return storage.runScript(script, keep);
      }
    };
    await start({ db, startLoop: startWakeLoop });
    await expect.poll(() => order).toContain("stopped");
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(order).toEqual(["1 answered", "2 answered", "3 answered", "4 answered", "stopped"]);
    expect([days(), log]).toEqual([["20270101: 1"], []]);

    await start();
    expect(days()).toEqual(Array(3).fill("20270101: 1"));
  });

  /** What the pages were told on the social line of the coins of their account. */
  const purses = () => heard.flatMap(([userId, message]) => (message.type === "SOCIAL_COINS" ? [[userId, message.balance]] : []));

  it("the service it gives obeys the switch of payouts, and tells the pages of whoever has other coins, at a table and in the lobby", async () => {
    const { service } = await start();
    const teamId = await found("ann");
    expect(told).toEqual([["ann", 5]]);
    rows("UPDATE teams SET bank = 100");
    const give = () => service.give({ leaderId: "ann", teamId, pressId: "press", memberId: "ann", amount: 7 });
    arePayoutsOn = false;
    expect(await give()).toBe("switched_off");
    arePayoutsOn = true;
    expect(await give()).toEqual({ isNew: true });
    expect(told).toEqual([["ann", 5], ["ann", 12]]);
    expect(purses()).toEqual(told);
  });
});
