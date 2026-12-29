import { PLAIN_CREST } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { ADMIN_IP, CREST, DAY, describeTeamsOverHttp, idOf, newPress, NOW, SIGNED_IN, type Name, type TeamPage } from "./teamWorld.js";

/** Teams in the admin's panel, over HTTP: what the house sees of them, and what it can mend. */

const REASON = "A rude name";
const HOUR = 3_600_000;

describeTeamsOverHttp("Teams in the admin's panel", (world) => {
  const { turned, sql, join, keyOf, press, found, letIn, ask, annsTeam, admin, audit, come, settled, pass, deleteAccount } = world;

  const mend = (teamId: string, change: object, reason: unknown = REASON): Promise<unknown> => admin("PATCH", `teams/${teamId}`, { ...change, reason });
  const team = (teamId: string) => admin("GET", `teams/${teamId}`) as Promise<{ readonly name: string; readonly tag: string; readonly crest: string } & Record<string, unknown>>;
  const signsOf = async (teamId: string): Promise<readonly string[]> => {
    const { name, tag, crest } = await team(teamId);
    return [name, tag, crest];
  };
  const list = (query = "") => admin("GET", `teams${query}`) as Promise<{ readonly teams: readonly ({ readonly name: string } & Record<string, unknown>)[]; readonly hasMore: boolean }>;
  const namesFor = async (words: string): Promise<readonly string[]> => (await list(`?q=${encodeURIComponent(words)}`)).teams.map(({ name }) => name);
  const person = (name: Name) => ({ id: idOf(name), name });
  /** What a page heard, without the line of the chat and the numbers. */
  const kindsHeard = (page: TeamPage): readonly string[] => page.heard().map((message) => (message.type === "SOCIAL_TEAM_LINE" ? `line: ${message.line.kind}, notice: ${message.notice}` : message.type));
  /** A deposit as the books have it. */
  const put = async (teamId: string, name: Name, amount: number): Promise<void> => {
    await world.trust(name);
    await world.pay(name, amount);
    expect(await press(name, "deposit", { teamId, pressId: newPress(), amount })).toMatchObject({ isNew: true });
  };

  describe("who may", () => {
    it("without a session nothing is told and nothing is changed", async () => {
      const teamId = await annsTeam();
      for (const path of ["teams", "teams/to-mend", `teams/${teamId}`, `teams/${teamId}/history`, `teams/crest/${CREST}`, `players/${idOf("ann")}/team`]) {
        for (const headers of [{}, { cookie: "admin_session=of-yesterday" }]) expect(await admin("GET", path, undefined, headers), path).toBe("401 unauthorized");
      }
      expect(await admin("PATCH", `teams/${teamId}`, { name: "Day Owls", reason: REASON }, {})).toBe("401 unauthorized");
      expect(await admin("PATCH", `teams/${teamId}`, { name: "Day Owls", reason: REASON }, { cookie: SIGNED_IN.cookie })).toBe("403 csrf_failed");
      expect([await signsOf(teamId), await audit()]).toEqual([["Night Owls", "OWL", CREST], []]);
    });

    it("what is not there is not found, and there is no way to coins, to the leader or to the end of a team", async () => {
      const teamId = await annsTeam();
      for (const path of ["teams/nowhere", "teams/nowhere/history", "teams/crest/9-9-9-9-9-9-v1", "teams/crest/1-1-2-1-2-1-v1"]) expect(await admin("GET", path), path).toBe("404 not_found");
      for (const path of ["bank", "chat", "leader"]) expect(await admin("GET", `teams/${teamId}/${path}`), path).toBe("404 Not found");
      expect(await mend("nowhere", { name: "Day Owls" })).toBe("404 not_found");
      for (const change of [{ bank: 5 }, { leader: idOf("ben") }, { closed: true }, { name: "Day Owls", bank: 5 }]) expect(await mend(teamId, change)).toBe("400 invalid_input");
      expect(await team(teamId)).toMatchObject({ name: "Night Owls", bank: 1_000, leaderId: idOf("ann"), closedAt: null });
    });
  });

  describe("a rude name", () => {
    it("is another one at once, with one entry in the audit log that has both", async () => {
      const teamId = await annsTeam();
      expect(await mend(teamId, { name: "  Day   Owls " })).toEqual({ isNew: true });
      expect(await signsOf(teamId)).toEqual(["Day Owls", "OWL", CREST]);
      expect(await press("cid", "apply", { teamId })).toEqual({ isNew: true });

      expect(await audit()).toEqual([
        {
          id: expect.any(String), action: "team.mend", targetType: "team", targetId: teamId, targetName: undefined, ip: ADMIN_IP, createdAt: NOW,
          summary: "Team “Night Owls”: the name is “Day Owls” now: A rude name",
          diff: { before: { name: "Night Owls" }, after: { name: "Day Owls" }, reason: REASON }
        }
      ]);
    });

    it("name, tag and crest go in one step, and each alone; sent again it changes nothing and writes nothing", async () => {
      const teamId = await annsTeam();
      const all = { name: "Day Owls", tag: "day", resetCrest: true };
      expect(await mend(teamId, all)).toEqual({ isNew: true });
      expect(await mend(teamId, all)).toEqual({ isNew: false });
      expect(await signsOf(teamId)).toEqual(["Day Owls", "DAY", PLAIN_CREST]);
      expect(await audit()).toMatchObject([
        {
          summary: "Team “Night Owls”: the name is “Day Owls” now, the tag DAY (was OWL), the crest the plain one: A rude name",
          diff: { before: { name: "Night Owls", tag: "OWL", crest: CREST }, after: { name: "Day Owls", tag: "DAY", crest: PLAIN_CREST } }
        }
      ]);
      expect(await mend(teamId, { tag: "SUN" })).toEqual({ isNew: true });
      expect(await signsOf(teamId)).toEqual(["Day Owls", "SUN", PLAIN_CREST]);
      expect(await audit()).toHaveLength(2);
    });

    it("can be written in other letters: a team is not in its own way", async () => {
      const teamId = await annsTeam();
      expect(await mend(teamId, { name: "NIGHT-OWLS", tag: "OWL" })).toEqual({ isNew: true });
      expect(await signsOf(teamId)).toEqual(["NIGHT-OWLS", "OWL", CREST]);
    });

    it("is not one that players may not have, nor another team's; without a reason nothing is done", async () => {
      const teamId = await annsTeam();
      await found("cid", "Day Owls", "DAY");
      const refusals = [
        [{ name: "Bad Owls" }, "409 name_not_allowed"],
        [{ name: "Ow" }, "409 name_too_short"],
        [{ tag: "OWLET" }, "409 tag_too_long"],
        [{ tag: "O1" }, "409 tag_sign"],
        [{ name: "day-0wls" }, "409 name_taken"],
        [{ tag: "day" }, "409 tag_taken"],
        [{ name: "Free Owls", tag: "day" }, "409 tag_taken"],
        [{}, "400 invalid_input"],
        [{ resetCrest: false }, "400 invalid_input"]
      ] as const;
      for (const [change, refusal] of refusals) expect(await mend(teamId, change), JSON.stringify(change)).toBe(refusal);
      for (const reason of [null, "", "  x  ", "x".repeat(301)]) expect(await mend(teamId, { name: "Free Owls" }, reason)).toBe("400 invalid_input");
      expect([await signsOf(teamId), await audit(), turned.drawn]).toEqual([["Night Owls", "OWL", CREST], [], [CREST]]);
    });

    it("of a closed team stays, and is free for others", async () => {
      const teamId = await annsTeam();
      for (const name of ["ben", "ann"]) await press(name, "leave", { teamId });
      expect(await mend(teamId, { name: "Day Owls" })).toBe("409 closed");
      const next = await found("cid");
      expect(await signsOf(next)).toEqual(["Night Owls", "OWL", CREST]);
    });
  });

  describe("who hears of it", () => {
    it("the whole team and whoever has asked to join, at once and without a notice; nobody else", async () => {
      const teamId = await annsTeam();
      for (const name of ["dan", "eve", "flo"]) await join(name);
      for (const name of ["cid", "dan"]) await press(name, "apply", { teamId });
      await press("ann", "applications/answer", { teamId, player: await keyOf("dan"), accept: false });
      const [ann, ben, cid, dan, eve] = [await come("ann"), await come("ben"), await come("cid"), await come("dan"), await come("eve")];
      await settled();
      for (const page of [ann, ben, cid, dan, eve]) page.heard();

      await mend(teamId, { name: "Day Owls" });
      await settled();
      const ofTeam = ["line: renamed, notice: false", "SOCIAL_TEAM_CHANGED"];
      expect([ann, ben, cid, dan, eve].map(kindsHeard)).toEqual([ofTeam, ofTeam, ["SOCIAL_TEAM_CHANGED"], ["SOCIAL_TEAM_CHANGED"], []]);

      await mend(teamId, { name: "Day Owls" });
      await settled();
      expect([ann, ben, cid, dan, eve].flatMap(kindsHeard)).toEqual([]);
    });

    it("the chat says it in a line without a name of anybody, new to all of them", async () => {
      const teamId = await annsTeam();
      await mend(teamId, { tag: "DAY" });
      const chat = (await (await world.send("ben", "GET", "/teams/chat")).json()) as { readonly lines: readonly object[] };
      expect(chat.lines.at(-1)).toEqual({ seq: 3, at: NOW, kind: "renamed" });
      expect((await come("ben")).heard()).toMatchObject([{ type: "SOCIAL_STATE", unread: { team: 1 } }]);
    });
  });

  describe("a new crest", () => {
    it("has its picture before anybody is told of it", async () => {
      const teamId = await annsTeam();
      await sql(`DELETE FROM team_crests`);
      expect(await mend(teamId, { resetCrest: true })).toEqual({ isNew: true });
      expect(turned.drawn.at(-1)).toBe(PLAIN_CREST);
      expect(await admin("GET", `teams/crest/${PLAIN_CREST}`)).toBe(`${PLAIN_CREST} 256`);
      expect(turned.drawn.filter((code) => code === PLAIN_CREST)).toHaveLength(1);
    });

    it("comes also when it could not be drawn: whoever looks at it has it drawn then", async () => {
      const teamId = await annsTeam();
      await sql(`DELETE FROM team_crests`);
      turned.canDraw = false;
      expect(await mend(teamId, { resetCrest: true })).toEqual({ isNew: true });
      expect(await admin("GET", `teams/crest/${PLAIN_CREST}`)).toBe("404 not_found");
      turned.canDraw = true;
      expect(await admin("GET", `teams/crest/${PLAIN_CREST}`)).toBe(`${PLAIN_CREST} 256`);
    });
  });

  describe("what the house sees", () => {
    it("teams, the newest first, the closed ones after them; a page at a time", async () => {
      const owls = await annsTeam();
      pass(HOUR);
      await join("dan");
      const foxes = await found("dan", "Red Foxes", "FOX");
      pass(HOUR);
      const gone = await found("cid", "Short Life", "GONE");
      await press("cid", "leave", { teamId: gone });
      await press("dan", "disband", { teamId: foxes, on: true });

      const { teams, hasMore } = await list();
      expect(teams).toEqual([
        { id: foxes, name: "Red Foxes", tag: "FOX", members: 1, leader: person("dan"), bank: 0, level: 0, createdAt: NOW + HOUR, closesAt: NOW + 2 * HOUR + 7 * DAY, closedAt: null },
        { id: owls, name: "Night Owls", tag: "OWL", members: 2, leader: person("ann"), bank: 1_000, level: 0, createdAt: NOW, closesAt: null, closedAt: null },
        { id: gone, name: "Short Life", tag: "GONE", members: 0, leader: null, bank: 0, level: 0, createdAt: NOW + 2 * HOUR, closesAt: null, closedAt: NOW + 2 * HOUR }
      ]);
      expect(hasMore).toBe(false);
      const pages = await Promise.all([list("?limit=2"), list("?limit=2&offset=2"), list("?limit=3")]);
      expect(pages.map((page) => [page.teams.length, page.teams.at(-1)!.name, page.hasMore])).toEqual([[2, "Night Owls", true], [1, "Short Life", false], [3, "Short Life", false]]);
    });

    it("finds a team by a part of its name or tag, however it is typed, by a member and by its id", async () => {
      const teamId = await annsTeam();
      await found("cid", "Сім'я", "РІД");
      for (const words of ["night", "NIGHT OWLS", "tow", "n1ght-0wls", " owl", "[OWL]", "Ben", teamId]) expect(await namesFor(words), words).toEqual(["Night Owls"]);
      for (const words of ["СІМЯ", "сім", "рід"]) expect(await namesFor(words), words).toEqual(["Сім'я"]);
      for (const words of ["foxes", "%", "_", "!!", "early"]) expect(await namesFor(words), words).toEqual([]);
      expect(await namesFor("  ")).toHaveLength(2);
    });

    it("who is in a team, what each put in and got, and what waits; never what was written", async () => {
      const teamId = await annsTeam();
      await join("dan");
      await letIn("ann", teamId, "cid");
      await put(teamId, "ben", 500);
      await put(teamId, "cid", 40);
      await press("ann", "give", { teamId, pressId: newPress(), player: await keyOf("cid"), amount: 300 });
      await press("cid", "leave", { teamId });
      await ask("ben", teamId, 77, "For my secret plan");
      await press("dan", "apply", { teamId });
      await press("ben", "chat", { teamId, sentId: newPress(), text: "Our own words" });
      await sql(`INSERT INTO bans (id, user_id, reason, kind, duration_label, created_at, created_by) VALUES ('b', @1, 'x', 'permanent', 'Permanent', 1, 'admin')`, idOf("ben"));
      await sql(`UPDATE users SET last_seen_at = NULL WHERE id = @1`, idOf("ann"));
      await sql(`UPDATE users SET last_seen_at = ${NOW - HOUR} WHERE id = @1`, idOf("ben"));

      const seen = await team(teamId);
      expect(seen).toEqual({
        id: teamId, name: "Night Owls", tag: "OWL", crest: CREST, level: 0, bank: 1_240, leaderId: idOf("ann"),
        createdAt: NOW, closesAt: null, closedAt: null, payoutsFrom: null,
        members: [
          { ...person("ann"), joinedAt: NOW, lastSeenAt: null, isBanned: false, putIn: 0, got: 0 },
          { ...person("ben"), joinedAt: NOW, lastSeenAt: NOW - HOUR, isBanned: true, putIn: 500, got: 0 }
        ],
        others: { putIn: 40, got: 300 },
        burned: 0,
        requests: [{ ...person("ben"), amount: 77, at: NOW }],
        applicants: [person("dan")]
      });
      const all = JSON.stringify([seen, await list(), await admin("GET", `teams/${teamId}/history`)]);
      for (const words of ["secret", "own words"]) expect(all).not.toContain(words);
      expect(await admin("GET", `players/${idOf("ben")}/team`)).toEqual({ team: { id: teamId, name: "Night Owls", tag: "OWL" } });
      expect(await admin("GET", `players/${idOf("cid")}/team`)).toEqual({ team: null });
    });

    it("a saved team's day, and of a closed one that nobody is in it and what was burned", async () => {
      const teamId = await annsTeam();
      await press("ann", "disband", { teamId, on: true });
      expect(await team(teamId)).toMatchObject({ closesAt: NOW + 7 * DAY, payoutsFrom: null });
      await press("ben", "keep", { teamId });
      expect(await team(teamId)).toMatchObject({ closesAt: null, payoutsFrom: NOW + 7 * DAY, leaderId: idOf("ben") });
      pass(7 * DAY);
      expect(await team(teamId)).toMatchObject({ payoutsFrom: null });
      await press("ben", "leave", { teamId });
      expect(await team(teamId)).toMatchObject({ closedAt: NOW + 7 * DAY, leaderId: null, members: [], bank: 0, burned: 1_000, requests: [], applicants: [] });
    });

    it("of one that closed on its day what its members were given, and the coin that could go to nobody", async () => {
      const teamId = await annsTeam();
      await world.bank(teamId, 1_001);
      await press("ann", "disband", { teamId, on: true });
      pass(7 * DAY);
      await world.closeDisbanded(teamId);
      expect(await team(teamId)).toMatchObject({ closedAt: NOW + 7 * DAY, bank: 0, members: [], others: { putIn: 0, got: 1_000 }, burned: 1 });
    });

    it("where the coins went, the newest first and a page at a time; whoever is deleted has no name there", async () => {
      const teamId = await annsTeam();
      const history = (query = "") => admin("GET", `teams/${teamId}/history${query}`) as Promise<{ readonly rows: readonly object[]; readonly hasMore: boolean }>;
      expect(await history()).toEqual({ rows: [], hasMore: false });
      await put(teamId, "ben", 500);
      await press("ann", "give", { teamId, pressId: newPress(), player: await keyOf("ben"), amount: 300 });
      const given = { at: NOW + 1, delta: -300, balance: 1_200, reason: "grant", member: person("ben"), by: person("ann") };
      const deposit = { at: NOW, delta: 500, balance: 1_500, reason: "deposit", member: person("ben"), by: person("ben") };
      expect(await history()).toEqual({ rows: [given, deposit], hasMore: false });
      expect(await history("?limit=1")).toEqual({ rows: [given], hasMore: true });
      expect(await history("?limit=1&offset=1")).toEqual({ rows: [deposit], hasMore: false });

      await deleteAccount("ben");
      expect(await history()).toMatchObject({ rows: [{ member: null, by: person("ann") }, { member: null, by: null }] });
      expect(await team(teamId)).toMatchObject({ others: { putIn: 500, got: 300 } });
    });

    it("a name that has a blocked word in it by now is one to mend", async () => {
      const teamId = await annsTeam();
      const dayOwls = await found("cid", "Day Owls", "DAY");
      expect(await admin("GET", "teams/to-mend")).toEqual({ teams: [] });
      await sql(`UPDATE teams SET name = 'Bad Owls' WHERE id = @1`, teamId);
      expect(await admin("GET", "teams/to-mend")).toEqual({ teams: [{ id: teamId, name: "Bad Owls", tag: "OWL" }] });
      await mend(teamId, { name: "Good Owls" });
      await sql(`UPDATE teams SET tag = 'BAD' WHERE name = 'Day Owls'`);
      expect(await admin("GET", "teams/to-mend")).toMatchObject({ teams: [{ name: "Day Owls", tag: "BAD" }] });
      await press("cid", "leave", { teamId: dayOwls });
      expect(await admin("GET", "teams/to-mend")).toEqual({ teams: [] });
    });
  });
});
