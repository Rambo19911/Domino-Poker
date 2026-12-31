import type { AddressInfo } from "node:net";

import { CRYSTAL_PRICE, freeNameSchema, myTeamSchema, TEAM_CONFIG, TEAM_PRICE, teamBehindLinkSchema, teamHistorySchema, teamListSchema, teamTableSchema, type MyTeam, type TeamHistory } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";
import type { z } from "zod";

import { createHealthHttpServer } from "../../src/httpServer.js";
import type { TeamChat } from "../../src/teams/TeamChat.js";
import { createTeamHandler } from "../../src/teams/teamRoutes.js";
import type { TeamService } from "../../src/teams/TeamService.js";
import { CREST, DAY, describeTeamsOverHttp, idOf, newPress, NOBODY, NOW, NOWHERE, type Name } from "./teamWorld.js";

/** What one can read in Teams, over HTTP: who sees what of a team. */

const HOUR = 3_600_000;
const { maxMembers, disbandDays, rejoinDays, requestDays, awayDays, rankedMembers, listedTeams, trustDays, trustGames } = TEAM_CONFIG;
/** The crystal of a team that has done nothing for it. */
const NO_CRYSTAL = { invested: 0, playedDays: 0, isOpen: true, knownLevel: 0, paid: null };
const NEEDS = { days: { done: 0, needed: trustDays }, games: { done: 0, needed: trustGames } };
/** A sum that stands nowhere but in a bank. */
const BANK = 918_273_645;

type Leader = Extract<MyTeam, { role: "leader" }>;
type Mate = Extract<MyTeam, { role: "member" }>;
type Outsider = Extract<MyTeam, { role: "none" }>;

describeTeamsOverHttp("what one can read in Teams", (world) => {
  const { turned, sql, join, keyOf, pay, trust, play, round, send, press, wish, found, letIn, bank, ask, annsTeam, now, pass, deleteAccount } = world;

  /** What a route answers, which is all that its form names and nothing else; or the status with the refusal. */
  const read = async <Answer>(who: Name | null, path: string, form: z.ZodType<Answer>, from?: string): Promise<Answer> => {
    const response = await send(who, "GET", `/teams/${path}`, undefined, from);
    const answer = (await response.json()) as { readonly error?: string };
    if (response.status !== 200) return `${response.status} ${answer.error}` as Answer;
    expect(form.parse(answer)).toEqual(answer);
    return answer as Answer;
  };
  const mine = <Role extends MyTeam = MyTeam>(who: Name) => read(who, "mine", myTeamSchema) as Promise<Role>;
  const list = (who: Name) => read(who, "list", teamListSchema);
  const standings = (who: Name | null, from?: string) => read(who, "table", teamTableSchema, from);
  const table = async (who: Name) => (await standings(who)).teams;
  /** What the table keeps is made anew. */
  const tableIsOld = () => pass(60_000);
  const history = (who: Name, before?: number) => read(who, `history${before === undefined ? "" : `?before=${before}`}`, teamHistorySchema);
  const free = (query: string, who = "ben") => read(who, `free?${query}`, freeNameSchema);
  const behindLink = (who: Name | null, code: string, from?: string) => read(who, `by-invite/${code}`, teamBehindLinkSchema, from);
  const codeOf = async (leader: Name): Promise<string> => (await mine<Leader>(leader)).inviteCode;
  /** The text of everything somebody can read, asked of every route. */
  const allReadBy = async (who: Name, code: string): Promise<string> =>
    (await Promise.all(["mine", "history", "list", "table", `by-invite/${code}`, "free?name=Night+Owls&tag=OWL"].map(async (path) => (await send(who, "GET", `/teams/${path}`)).text()))).join("\n");

  const face = async (name: Name) => ({ u: await keyOf(name), name, avatar: "avatar-01" });
  const seen = (name: Name, at: number) => sql(`UPDATE users SET last_seen_at = @1 WHERE id = @2`, at, idOf(name));
  /** Makes somebody new a member without asking anybody. */
  const put = async (teamId: string, name: Name): Promise<void> => {
    await join(name);
    await sql(`INSERT INTO team_members (user_id, team_id, joined_at) VALUES (@1, @2, @3)`, idOf(name), teamId, now());
  };
  const wear = (name: Name, loadout: object) => sql(`INSERT INTO user_loadout (user_id, loadout, updated_at) VALUES (@1, @2, 1)`, idOf(name), JSON.stringify(loadout));
  const isNew = { isNew: true };

  describe("how it ended with a team", () => {
    it("who was removed while away reads it once, also on a second device", async () => {
      const teamId = await annsTeam();
      await sql(`INSERT INTO team_ledger (id, team_id, delta, balance, reason, ref, member_id, by_id, created_at) VALUES ('given', @1, 300, 1000, 'deposit', 'given', @2, @2, @3)`, teamId, idOf("ben"), now());
      pass(5);
      expect(await press("ann", "remove", { teamId, player: await keyOf("ben"), reason: "We never see you" })).toEqual({ share: 300 });

      const ended = { how: "removed", team: "Night Owls", at: NOW + 5, share: 300, reason: "We never see you" };
      for (const _device of [1, 2]) expect(await mine("ben")).toEqual({ role: "none", ended, applied: [], refusedBy: [] });
      expect(await press("ben", "seen", { ended: NOW + 5 })).toEqual({ read: true });
      for (const _device of [1, 2]) expect(await mine("ben")).toMatchObject({ role: "none", ended: null });

      // Removed anew: the second device says only now that it has read the first.
      await letIn("ann", teamId, "ben");
      pass(1);
      await press("ann", "remove", { teamId, player: await keyOf("ben") });
      expect(await press("ben", "seen", { ended: NOW + 5 })).toEqual({ read: true });
      expect((await mine<Outsider>("ben")).ended).toEqual({ ...ended, at: NOW + 6, share: 0, reason: null });
      // Nobody reads it for another, and who was put out may join any other team at once.
      for (const other of ["ann", "cid"]) await press(other, "seen", { ended: NOW + 6 });
      expect(await mine("ben")).toMatchObject({ ended: { at: NOW + 6 } });
      expect((await list("ben")).joinAnotherFrom).toBeNull();
    });

    it("a member of a team that closed on its day reads so with the share, and who left by themselves reads nothing", async () => {
      const teamId = await annsTeam();
      await letIn("ann", teamId, "cid");
      await press("cid", "leave", { teamId });
      expect((await mine<Outsider>("cid")).ended).toBeNull();
      await press("ann", "disband", { teamId, on: true });
      pass(disbandDays * DAY);
      await world.closeDisbanded(teamId);
      for (const who of ["ann", "ben"]) expect((await mine<Outsider>(who)).ended).toEqual({ how: "closed", team: "Night Owls", at: now(), share: 500 });
    });

    it("whoever disbanded a team that a member then saved is told that it goes on without them", async () => {
      const teamId = await annsTeam();
      await press("ann", "disband", { teamId, on: true });
      expect(await press("ben", "keep", { teamId })).toEqual(isNew);
      expect((await mine<Outsider>("ann")).ended).toEqual({ how: "saved", team: "Night Owls", at: NOW });
      await press("ann", "seen", { ended: NOW });
      expect((await mine<Outsider>("ann")).ended).toBeNull();
      // She waits all the same: it is the reading that is over, not the days.
      expect((await list("ann")).joinAnotherFrom).toBe(NOW + rejoinDays * DAY);
    });
  });

  describe("who sees what", () => {
    it("a stranger sees name, crest, level and number of members, and nothing of the bank or of who is in the team", async () => {
      const teamId = await annsTeam();
      await bank(teamId, BANK);
      await ask("ben", teamId, 5, "For my secret plan");
      await sql(`UPDATE teams SET level = 7`);
      for (const name of ["ann", "ben"]) await seen(name, NOW - 5);
      const team = { teamId, name: "Night Owls", tag: "OWL", crest: CREST, level: 7, members: 2, isAwake: true, leader: { name: "ann", seenAt: NOW - 5 }, applyFrom: null };
      const code = await codeOf("ann");

      expect(await mine("cid")).toEqual({ role: "none", ended: null, applied: [], refusedBy: [] });
      expect(await list("cid")).toEqual({ teams: [team], isAnyTeam: true, joinAnotherFrom: null });
      expect([await behindLink("cid", code), await behindLink(null, code)]).toEqual([{ team }, { team }]);
      expect(await history("cid")).toBe("409 not_member");

      // Who has asked to be let in sees no more than that.
      const secrets = [String(BANK), "secret plan", '"ben"', await keyOf("ben"), await keyOf("ann")];
      const text = await allReadBy("cid", code);
      await press("cid", "apply", { teamId });
      expect(await mine("cid")).toEqual({ role: "none", ended: null, applied: [team], refusedBy: [] });
      for (const secret of [...secrets, "bank", "invested", "inviteCode"]) expect([secret, (text + (await allReadBy("cid", code))).includes(secret)]).toEqual([secret, false]);
      // The trap is one: a member reads all of these.
      const known = await allReadBy("ben", code);
      for (const secret of secrets) expect([secret, known.includes(secret)]).toEqual([secret, true]);
    });

    it("who is refused reads by whom, until they have read it", async () => {
      const teamId = await annsTeam();
      await press("cid", "apply", { teamId });
      await press("ann", "applications/answer", { teamId, player: await keyOf("cid"), accept: false });
      for (const _device of [1, 2]) expect(await mine("cid")).toEqual({ role: "none", ended: null, applied: [], refusedBy: [{ teamId, name: "Night Owls" }] });
      await press("cid", "apply/read", { teamId });
      expect((await mine<Outsider>("cid")).refusedBy).toEqual([]);
    });

    it("a member sees the bank, the others and who asks for coins; only the leader sees who wants to join, the link, and what can be done with whom", async () => {
      const teamId = await annsTeam();
      await bank(teamId, BANK);
      await join("dan");
      for (const name of ["cid", "dan"]) await press(name, "apply", { teamId });
      pass(1);
      const requestId = await ask("ben", teamId, 100, "The cup");
      turned.here.set(idOf("ann"), NOW);
      await seen("ben", NOW - 3 * DAY);
      await sql(`INSERT INTO team_ledger (id, team_id, delta, balance, reason, ref, member_id, by_id, created_at) VALUES ('given', @1, 300, 1000, 'deposit', 'given', @2, @2, @3)`, teamId, idOf("ben"), now());

      const [ann, ben, cid, dan] = [await face("ann"), await face("ben"), await face("cid"), await face("dan")];
      const all = {
        teamId, name: "Night Owls", tag: "OWL", crest: CREST, level: 0, rank: null, bank: BANK, crystal: NO_CRYSTAL, closes: null, payoutsFrom: null, depositNeeds: NEEDS,
        requests: [{ requestId, player: ben, amount: 100, reason: "The cup", at: NOW + 1 }]
      };
      const [annsRow, bensRow] = [
        { player: ann, isLeader: true, invested: 0, playedToday: false, presence: { online: true } },
        { player: ben, isLeader: false, invested: 0, playedToday: false, presence: { online: false, seenAt: NOW - 3 * DAY } }
      ];
      expect(await mine("ben")).toEqual({ ...all, role: "member", members: [annsRow, bensRow], may: { save: false, request: false } });
      expect(await mine("ann")).toEqual({
        ...all,
        role: "leader",
        members: [{ ...annsRow, canLead: false, removal: null }, { ...bensRow, canLead: true, removal: { share: 300 } }],
        applicants: [cid, dan],
        inviteCode: expect.stringMatching(/^\w{6}$/u),
        nextLeader: ben,
        may: { save: false, pay: true, disband: true, takeBack: false }
      });
      const known = await allReadBy("ben", "NOBODY");
      for (const secret of [cid.u, dan.u, await codeOf("ann")]) expect(known).not.toContain(secret);
    });

    it("members see what each of them wears, as in every list of players, and nobody else is told it", async () => {
      const teamId = await annsTeam();
      await put(teamId, "dan");
      const look = { frame: "frame.brushed-steel", title: "title.night-owl", plate: "plate.steel" };
      // Of the rest a row shows nothing, and an item this release does not know is not worn.
      await wear("ann", { ...look, back: "back.obsidian-hex", theme: "theme.bubbles" });
      await wear("ben", { frame: "frame.of-a-later-release", title: "title.night-owl" });
      for (const who of ["ann", "ben"]) {
        const { members } = await mine<Mate | Leader>(who);
        expect(members.map(({ player, loadout }) => [player.name, loadout])).toEqual([["ann", look], ["ben", { title: "title.night-owl" }], ["dan", undefined]]);
      }
      await ask("ben", teamId, 5);
      await press("cid", "apply", { teamId });
      const { requests, applicants, nextLeader } = await mine<Leader>("ann");
      expect(JSON.stringify([requests, applicants, nextLeader])).not.toContain("title.");
      expect(await allReadBy("cid", await codeOf("ann"))).not.toMatch(/loadout|title\./u);
    });

    it("members stand in the order they joined, and those who ask in the order they asked", async () => {
      const teamId = await found("cid");
      for (const name of ["ben", "dan", "ann"]) {
        pass(1);
        await put(teamId, name);
      }
      // Not the order in which the database has them.
      for (const [name, before] of [["ann", 1], ["dan", 3], ["ben", 2]] as const) {
        await sql(`UPDATE team_requests SET created_at = @1 WHERE id = @2`, now() - before, await ask(name, teamId, 5));
      }
      const { members, requests } = await mine<Leader>("cid");
      expect([members, requests].map((rows) => rows.map(({ player }) => player.name))).toEqual([["cid", "ben", "dan", "ann"], ["dan", "ben", "ann"]]);
    });

    it("what a member has put into the crystal counts for their share as what they put into the bank, and only since they joined", async () => {
      const teamId = await annsTeam();
      await bank(teamId, 1_000);
      for (const [id, amount, at] of [["before", 400, now() - 1], ["since", 30, now()]] as const) {
        await sql(`INSERT INTO crystal_investments (id, team_id, user_id, amount, created_at) VALUES (@1, @2, @3, @4, @5)`, id, teamId, idOf("ben"), amount, at);
      }
      expect((await mine<Leader>("ann")).members[1]!.removal).toEqual({ share: 30 });
    });

    it("everybody in the team sees who has given the crystal how much since they joined, what it holds, and whether it takes more", async () => {
      const teamId = await annsTeam();
      for (const name of ["ann", "ben"]) {
        await trust(name);
        await pay(name, 2_000_000);
      }
      await letIn("ann", teamId, "cid");
      const invest = (who: Name, amount: number) => press(who, "invest", { teamId, pressId: newPress(), amount });
      await invest("ben", 900_000);
      await invest("ann", 100_000);
      await invest("ben", 5);
      const seenBy = async (who: Name) => {
        const { crystal, level, members } = await mine<Mate | Leader>(who);
        return [crystal, level, members.map(({ player, invested }) => [player.name, invested])];
      };
      const all = { invested: 1_000_005, playedDays: 0, isOpen: true, knownLevel: 0, paid: null };
      for (const who of ["ann", "ben", "cid"]) expect(await seenBy(who)).toEqual([all, 1, [["ann", 100_000], ["ben", 900_005], ["cid", 0]]]);

      // Who comes back begins anew, and the crystal keeps what they gave.
      pass(1);
      await press("ben", "leave", { teamId });
      expect(await seenBy("cid")).toEqual([all, 1, [["ann", 100_000], ["cid", 0]]]);
      pass(1);
      await letIn("ann", teamId, "ben");
      expect(await seenBy("ben")).toEqual([{ ...all, knownLevel: 1 }, 1, [["ann", 100_000], ["cid", 0], ["ben", 0]]]);

      turned.isCrystalOn = false;
      expect(await seenBy("cid")).toMatchObject([{ ...all, isOpen: false }, 1, expect.anything()]);
      turned.isCrystalOn = true;
      await sql(`UPDATE teams SET invested = @1, played_days = 34`, CRYSTAL_PRICE);
      expect((await seenBy("cid"))[0]).toEqual({ invested: CRYSTAL_PRICE, playedDays: 34, isOpen: false, knownLevel: 0, paid: null });
    });

    it("each member sees who has played today, what the crystal paid for yesterday and their own part of it, until they have seen it on one of their devices", async () => {
      const teamId = await annsTeam();
      await letIn("ann", teamId, "cid");
      await join("dan");
      await sql(`UPDATE teams SET level = 10, invested = 96000000, played_days = 90`);
      const lamps = async (who: Name) => (await mine<Mate | Leader>(who)).members.map(({ player, playedToday }) => `${player.name} ${playedToday}`);
      const paid = async (who: Name) => (await mine<Mate | Leader>(who)).crystal!.paid;
      const saw = (who: Name, day: string, team = teamId) => press(who, "seen", { teamId: team, day });
      for (const name of ["ann", "ben", "ben", "dan"]) await play(name);
      expect([await lamps("ben"), await paid("ben")]).toEqual([["ann true", "ben true", "cid false"], null]);

      // A minute after midnight it is another day, and the last one is not paid yet.
      pass(DAY - 8 * HOUR + 60_000);
      expect([await lamps("ben"), await paid("ben")]).toEqual([["ann false", "ben false", "cid false"], null]);
      pass(60_000);
      await round();
      const friday = { day: "20270115", income: 169_000, own: 19_500, isSeen: false };
      expect([await paid("ann"), await paid("ben"), await paid("cid")]).toEqual([friday, friday, { ...friday, own: 0 }]);
      expect((await mine<Mate>("ben")).bank).toBe(1_000 + 169_000);
      expect((await history("ben")).rows).toEqual([{ at: NOW - 8 * HOUR + DAY, delta: 169_000, balance: 170_000, reason: "income", member: null, by: null }]);
      // Who comes after the day was not in it, though he has played on it.
      await letIn("ann", teamId, "dan");
      expect(await paid("dan")).toEqual({ ...friday, own: 0 });

      expect([await saw("ben", "20270115"), await saw("cid", "20270115", NOWHERE)]).toEqual([{ read: true }, { read: true }]);
      for (const _device of [1, 2]) expect(await paid("ben")).toEqual({ ...friday, isSeen: true });
      expect([await paid("ann"), await paid("cid")]).toEqual([friday, { ...friday, own: 0 }]);

      await play("ben");
      pass(DAY);
      await round();
      const saturday = { day: "20270116", income: 149_500, own: 19_500, isSeen: false };
      expect([await paid("ben"), await paid("ann")]).toEqual([saturday, { ...saturday, own: 0 }]);
      await saw("ben", "20270116");
      // The other device says only now that it has shown the day before.
      await saw("ben", "20270115");
      expect(await paid("ben")).toEqual({ ...saturday, isSeen: true });

      // Nobody has played on Sunday; and what a team without a level gets for a day is nothing.
      pass(DAY);
      await round();
      expect(await paid("ben")).toBeNull();
      await sql(`UPDATE teams SET level = 0, invested = 0`);
      await play("ben");
      pass(DAY);
      await round();
      expect([await paid("ben"), (await mine<Mate>("ben")).crystal!.playedDays]).toEqual([null, 93]);
    });

    it("each member reads which level they have seen the crystal grow to, on whatever device; who joins knows the one of then", async () => {
      const teamId = await annsTeam();
      const known = async (who: Name) => (await mine<Mate | Leader>(who)).crystal!.knownLevel;
      const saw = (who: Name, level: number, team = teamId) => press(who, "seen", { teamId: team, level });
      await sql(`UPDATE teams SET level = 4, invested = 10000000`);
      expect([await known("ann"), await known("ben")]).toEqual([0, 0]);
      for (const level of [2, 4]) expect(await saw("ben", level)).toEqual({ read: true });
      // The other device says only now what it has shown.
      await saw("ben", 3);
      await saw("ann", 4, NOWHERE);
      expect([await known("ann"), await known("ben")]).toEqual([0, 4]);
      await letIn("ann", teamId, "cid");
      expect(await known("cid")).toBe(4);
      await sql(`UPDATE teams SET level = 6`);
      expect([await known("ann"), await known("ben"), await known("cid")]).toEqual([0, 4, 4]);
      // Who comes back knows it as it is then.
      await press("ben", "leave", { teamId });
      await letIn("ann", teamId, "ben");
      expect(await known("ben")).toBe(6);
    });

    it("nobody's purse is told to anybody, not even by the share of who is removed", async () => {
      const teamId = await annsTeam();
      await sql(`INSERT INTO team_ledger (id, team_id, delta, balance, reason, ref, member_id, by_id, created_at) VALUES ('given', @1, 300, 1000, 'deposit', 'given', @2, @2, @3)`, teamId, idOf("ben"), now());
      const before = await mine("ann");
      expect(before).toMatchObject({ members: [{ removal: null }, { removal: { share: 300 } }] });
      // A purse without room for the whole share.
      await pay("ben", 1_999_999_990);
      expect(await mine("ann")).toEqual(before);
    });

    it("a founder alone: nobody leads after them, and whoever is trusted needs nothing before a deposit", async () => {
      await found("ann");
      expect(await mine("ann")).toMatchObject({ role: "leader", nextLeader: null, requests: [], applicants: [], depositNeeds: NEEDS, members: [{ presence: { online: false, seenAt: null } }] });
      await trust("ann");
      expect(await mine("ann")).toMatchObject({ depositNeeds: null });
    });

    it("a request that has waited too long and an account that is gone are told to nobody", async () => {
      const teamId = await annsTeam();
      await letIn("ann", teamId, "cid");
      for (const name of ["ben", "cid"]) await ask(name, teamId, 5);
      await deleteAccount("cid");
      expect((await mine<Mate>("ben")).requests.map(({ player }) => player.name)).toEqual(["ben"]);
      pass(requestDays * DAY);
      expect(await mine("ben")).toMatchObject({ requests: [], may: { request: true } });
      expect(await mine("ghost")).toEqual({ role: "none", ended: null, applied: [], refusedBy: [] });
    });
  });

  describe("what one may do is what a press does", () => {
    /** What the test looks at in either answer. */
    interface Mays {
      readonly may: Mate["may"] & Leader["may"];
      readonly members: Leader["members"];
    }
    interface Deed {
      readonly who: "lead" | "mate";
      readonly allowed: (answer: Mays) => boolean;
      readonly press: (lead: Name, mate: Name, teamId: string) => Promise<unknown>;
    }
    const DEEDS: Readonly<Record<string, Deed>> = {
      "the member asks": { who: "mate", allowed: ({ may }) => may.request, press: (_, mate, teamId) => press(mate, "request", { teamId, pressId: newPress(), amount: 1, reason: "The cup" }) },
      "the member saves": { who: "mate", allowed: ({ may }) => may.save, press: (_, mate, teamId) => press(mate, "keep", { teamId }) },
      "the leader saves": { who: "lead", allowed: ({ may }) => may.save, press: (lead, _, teamId) => press(lead, "keep", { teamId }) },
      "the leader pays": { who: "lead", allowed: ({ may }) => may.pay, press: (lead, _, teamId) => press(lead, "give", { teamId, pressId: newPress(), player: null, amount: 1 }) },
      "the leader disbands": { who: "lead", allowed: ({ may }) => may.disband, press: (lead, _, teamId) => press(lead, "disband", { teamId, on: true }) },
      "the leader takes it back": { who: "lead", allowed: ({ may }) => may.takeBack, press: (lead, _, teamId) => press(lead, "disband", { teamId, on: false }) },
      "the leader removes": {
        who: "lead",
        allowed: ({ members }) => members[1]!.removal !== null,
        press: async (lead, mate, teamId) => press(lead, "remove", { teamId, player: await keyOf(mate) })
      },
      "the leader hands over": {
        who: "lead",
        allowed: ({ members }) => members[1]!.canLead,
        press: async (lead, mate, teamId) => press(lead, "leader", { teamId, player: await keyOf(mate) })
      }
    };
    /** What of these one may do. `prepare` is given a team with a leader and a member. */
    const states: readonly (readonly [string, (lead: Name, mate: Name, teamId: string) => Promise<unknown>, readonly string[]])[] = [
      ["on an ordinary day", async () => undefined, ["the member asks", "the leader pays", "the leader disbands", "the leader removes", "the leader hands over"]],
      ["while the member's request waits", (_, mate, teamId) => ask(mate, teamId, 1), ["the leader pays", "the leader disbands", "the leader removes", "the leader hands over"]],
      [
        "when the leader has disbanded the team",
        (lead, _, teamId) => press(lead, "disband", { teamId, on: true }),
        ["the member asks", "the member saves", "the leader pays", "the leader takes it back", "the leader removes", "the leader hands over"]
      ],
      [
        "when who disbanded it leads no more",
        async (lead, mate, teamId) => {
          await press(lead, "leader", { teamId, player: await keyOf(mate) });
          await press(mate, "disband", { teamId, on: true });
          await press(mate, "leader", { teamId, player: await keyOf(lead) });
        },
        ["the member asks", "the leader saves", "the leader pays", "the leader takes it back", "the leader removes", "the leader hands over"]
      ],
      [
        "when the day has come and the team still waits for its end",
        async (lead, _, teamId) => {
          await press(lead, "disband", { teamId, on: true });
          await sql(`UPDATE teams SET disbands_at = @1 WHERE id = @2`, now(), teamId);
        },
        ["the member asks", "the leader pays", "the leader removes", "the leader hands over"]
      ],
      [
        "while a saved team pays nothing",
        (_, __, teamId) => sql(`UPDATE teams SET payouts_from = @1 WHERE id = @2`, now() + 1, teamId),
        ["the member asks", "the leader disbands", "the leader removes", "the leader hands over"]
      ],
      [
        "when a saved team pays again",
        (_, __, teamId) => sql(`UPDATE teams SET payouts_from = @1 WHERE id = @2`, now(), teamId),
        ["the member asks", "the leader pays", "the leader disbands", "the leader removes", "the leader hands over"]
      ],
      ["while payouts are switched off", async () => void (turned.arePayoutsOn = false), ["the member asks", "the leader disbands", "the leader hands over"]],
      [
        "when the member is away",
        async (lead, mate) => {
          pass(3 * 60_000);
          await seen(lead, now());
          await seen(mate, now() - awayDays * DAY);
        },
        ["the member asks", "the leader pays", "the leader disbands", "the leader removes"]
      ]
    ];

    it.each(states)("%s", async (_state, prepare, allowed) => {
      for (const [n, [name, deed]] of Object.entries(DEEDS).entries()) {
        turned.arePayoutsOn = true;
        const [lead, mate] = [`lead-${n}`, `mate-${n}`];
        for (const one of [lead, mate]) await join(one);
        const teamId = await found(lead, `Team ${String.fromCharCode(97 + n)}`, `T${String.fromCharCode(97 + n)}`);
        await sql(`INSERT INTO team_members (user_id, team_id, joined_at) VALUES (@1, @2, @3)`, idOf(mate), teamId, now() + 1);
        await bank(teamId, 1_000);
        await prepare(lead, mate, teamId);

        const may = deed.allowed((await mine(deed.who === "lead" ? lead : mate)) as unknown as Mays);
        const answer = await deed.press(lead, mate, teamId);
        const done = typeof answer === "object" && !("isNew" in answer! && answer.isNew === false);
        expect([name, may, done]).toEqual([name, allowed.includes(name), allowed.includes(name)]);
      }
    });

    it("the page says when it ends, who then goes alone, and from when a saved team pays", async () => {
      const teamId = await annsTeam();
      await press("ann", "disband", { teamId, on: true });
      const closes = { at: NOW + disbandDays * DAY, by: await face("ann") };
      for (const who of ["ann", "ben"]) expect(await mine(who)).toMatchObject({ closes, payoutsFrom: null });
      // Who has disbanded it and is no member any more leaves nobody alone.
      await press("ann", "leave", { teamId });
      expect(await mine("ben")).toMatchObject({ role: "leader", closes: { ...closes, by: null } });
      await press("ben", "keep", { teamId });
      expect(await mine("ben")).toMatchObject({ closes: null, payoutsFrom: closes.at });
      pass(disbandDays * DAY);
      expect(await mine("ben")).toMatchObject({ payoutsFrom: null });
    });
  });

  describe("who leads is looked at when a member opens Teams", () => {
    it("a leader who has been away for ten days is followed at once, and the member reads it with the same answer", async () => {
      const teamId = await annsTeam();
      pass(awayDays * DAY);
      await seen("ben", now());
      await seen("ann", now() - awayDays * DAY);
      await press("cid", "apply", { teamId });
      expect(await mine("ben")).toMatchObject({ role: "leader", applicants: [{ name: "cid" }], members: [{ isLeader: false }, { isLeader: true }] });
      expect(await mine("ann")).toMatchObject({ role: "member" });
    });

    it("a team whose leader stays is only read: nothing is held and nothing is written", async () => {
      await annsTeam();
      turned.asked.length = 0;
      await mine("ben");
      expect(turned.asked.length).toBeGreaterThan(0);
      for (const question of turned.asked) expect(question).toMatch(/^\s*SELECT(?!.*\bFOR (?:KEY |NO KEY )?(?:SHARE|UPDATE)\b)/su);
    });
  });

  describe("the books of the bank", () => {
    const write = async (teamId: string, count: number): Promise<void> => {
      for (let n = 1; n <= count; n += 1) {
        await sql(`INSERT INTO team_ledger (id, team_id, delta, balance, reason, ref, member_id, by_id, created_at) VALUES (@1, @2, 1, @3, 'deposit', 'ref', @4, @4, @5)`, `${teamId} ${n}`, teamId, n, idOf("ben"), NOW + n);
      }
    };

    it("come by pages, each asked for with what the one before gave, and none is missing or comes twice", async () => {
      const teamId = await annsTeam();
      expect(await history("ben")).toEqual({ rows: [], next: null });
      await write(teamId, 61);
      const pages: TeamHistory[] = [await history("ann")];
      while (pages.at(-1)!.next !== null) pages.push(await history("ann", pages.at(-1)!.next!));
      expect(pages.map(({ rows }) => rows.length)).toEqual([30, 30, 1]);
      expect(pages.flatMap(({ rows }) => rows.map(({ balance }) => balance))).toEqual(Array.from({ length: 61 }, (_, n) => 61 - n));
      const ben = await face("ben");
      expect(pages[0]!.rows[0]).toEqual({ at: NOW + 61, delta: 1, balance: 61, reason: "deposit", member: ben, by: ben });
      // Exactly one page more is the last.
      expect(await history("ann", NOW + 31)).toMatchObject({ next: null });
    });

    it("are for members alone, and who has deleted their account is not named", async () => {
      const teamId = await annsTeam();
      await write(teamId, 1);
      expect([await history("cid"), await history("ghost")]).toEqual(["409 not_member", "409 not_member"]);
      await deleteAccount("ben");
      expect((await history("ann")).rows).toMatchObject([{ delta: 1, member: null, by: null }]);
      await press("ann", "leave", { teamId });
      expect(await history("ann")).toBe("409 not_member");
    });

    it("a page that asks for rubbish hears so", async () => {
      await annsTeam();
      for (const before of ["", "x", "-1", "1.5", "1e3", "9".repeat(17), "0x10"]) expect([before, await read("ann", `history?before=${before}`, teamHistorySchema)]).toEqual([before, "400 invalid_input"]);
    });
  });

  describe("the teams one can join", () => {
    it("who left waits for every team but the one they left, and the time that is told is the first at which a press is taken", async () => {
      const owls = await annsTeam();
      await pay("cid", TEAM_PRICE);
      await press("cid", "create", wish("Foxes", "FOX"));
      const foxes = (await mine<Leader>("cid")).teamId;
      const code = await codeOf("cid");
      expect(await press("ben", "leave", { teamId: owls })).toEqual({ closed: false });

      const from = NOW + rejoinDays * DAY;
      for (const name of ["ann", "cid"]) await seen(name, from);
      const told = async () => {
        const { teams, joinAnotherFrom } = await list("ben");
        return [joinAnotherFrom, ...teams.map(({ teamId, applyFrom }) => [teamId === owls ? "owls" : "foxes", applyFrom]).sort(), (await behindLink("ben", code)).team!.applyFrom];
      };
      pass(from - NOW - 1);
      expect(await told()).toEqual([from, ["foxes", from], ["owls", null], from]);
      expect([await press("ben", "apply", { teamId: foxes }), await press("ben", "apply", { teamId: owls })]).toEqual(["409 waits", isNew]);
      pass(1);
      expect(await told()).toEqual([null, ["foxes", null], ["owls", null], null]);
      expect(await press("ben", "apply", { teamId: foxes })).toEqual(isNew);
    });

    it("an empty list says whether there is no team yet or no place in any", async () => {
      expect(await list("cid")).toEqual({ teams: [], isAnyTeam: false, joinAnotherFrom: null });
      const teamId = await found("ann");
      await seen("ann", now());
      for (let n = 1; n < maxMembers; n += 1) {
        expect((await list("cid")).teams).toHaveLength(1);
        await put(teamId, `m${n}`);
      }
      expect(await list("cid")).toEqual({ teams: [], isAnyTeam: true, joinAnotherFrom: null });
      for (let n = 0; n < maxMembers; n += 1) await press(n === 0 ? "ann" : `m${n}`, "leave", { teamId });
      expect(await list("cid")).toMatchObject({ isAnyTeam: false });
    });

    it("a leader's link leads to a full team and to one that sleeps too, and to none that is closed or never was", async () => {
      const teamId = await annsTeam();
      const code = await codeOf("ann");
      for (let n = 2; n < maxMembers; n += 1) await put(teamId, `m${n}`);
      pass(awayDays * DAY);
      expect(await behindLink("cid", code)).toMatchObject({ team: { teamId, members: maxMembers, isAwake: false } });
      expect((await list("cid")).teams).toEqual([]);
      for (const wrong of ["", "NOBODY", code.toLowerCase(), `${code}/`, `${code}x`, "%00", "%"]) expect([wrong, await behindLink("cid", wrong)]).toEqual([wrong, { team: null }]);
      for (const who of ["ann", "ben", ...Array.from({ length: maxMembers - 2 }, (_, n) => `m${n + 2}`)]) await press(who, "leave", { teamId });
      expect(await behindLink("cid", code)).toEqual({ team: null });
    });

    it("the table has teams with enough members in which somebody was here lately, the highest rating first; of its own team each member reads the place", async () => {
      const teamOf = async (name: string, level: number, count: number): Promise<string> => {
        await join(name);
        const teamId = await found(name, `Team of ${name}`, name);
        for (let n = 1; n < count; n += 1) await put(teamId, `${name}-${n}`);
        await sql(`UPDATE teams SET level = @1 WHERE id = @2`, level, teamId);
        await seen(name, NOW);
        return teamId;
      };
      const [low, high] = [await teamOf("low", 1, rankedMembers), await teamOf("high", 9, maxMembers)];
      await teamOf("few", 30, rankedMembers - 1);
      await teamOf("gone", 20, rankedMembers);
      await seen("gone", NOW - awayDays * DAY - HOUR);
      await sql(`INSERT INTO rating_weeks (user_id, week, before, online, league) VALUES (@1, '20270104', 1300, 0, 0)`, idOf("low-1"));
      expect(await table("cid")).toEqual([]);
      // The server starts for the first time with a table of the week.
      await round();
      tableIsOld();
      const row = (teamId: string, name: string, level: number, members: number, rating: number, rank: number) => ({ teamId, name: `Team of ${name}`, tag: name.toUpperCase(), crest: CREST, level, members, rating, rank });
      expect(await table("cid")).toEqual([row(low, "low", 1, rankedMembers, 1_100, 1), row(high, "high", 9, maxMembers, 1_000, 2)]);
      const placeOf = async (who: Name) => (await mine<Leader | Mate>(who)).rank;
      expect([await placeOf("low"), await placeOf("low-2"), await placeOf("high-1"), await placeOf("few"), await placeOf("gone")]).toEqual([1, 1, 2, null, null]);

      // Who reads is told of their own team: its place now, or that it has none.
      const ownOf = async (who: Name | null) => (await standings(who)).own;
      expect(await ownOf("low-2")).toEqual({ ...row(low, "low", 1, rankedMembers, 1_100, 1), place: 1 });
      expect(await ownOf("high")).toEqual({ ...row(high, "high", 9, maxMembers, 1_000, 2), place: 2 });
      expect(await ownOf("few-1")).toEqual({ teamId: expect.any(String), name: "Team of few", tag: "FEW", crest: CREST, level: 30, members: rankedMembers - 1, rating: null, rank: null, place: null });
      expect([await ownOf("cid"), await ownOf(null)]).toEqual([null, null]);
      expect((await standings(null)).teams).toEqual(await table("cid"));
    });

    it("the table is made once in a minute for everybody, and one that failed is made again", async () => {
      await join("cid");
      const teamId = await annsTeam();
      await put(teamId, "dan");
      await sql(`UPDATE users SET last_seen_at = ${NOW}`);
      await round();
      turned.broken = /team_weeks/u;
      expect(await standings("cid")).toBe("500 internal_error");
      turned.broken = undefined;
      const levels = async () => (await table("cid")).map(({ level }) => level);
      expect(await levels()).toEqual([0]);
      await sql(`UPDATE teams SET level = 4`);
      pass(59_999);
      expect(await levels()).toEqual([0]);
      pass(1);
      expect(await levels()).toEqual([4]);
    });

    it("list and table end somewhere", async () => {
      const many = listedTeams + 1;
      for (let n = 0; n < many; n += 1) {
        await sql(`INSERT INTO teams (id, name, name_key, tag, tag_key, crest, leader_id, invite_code, closed_through, created_at) VALUES (@1, @1, @1, @1, @1, 'c', 'nobody', @1, '20270101', 1)`, `t${n}`);
        for (let m = 0; m < rankedMembers; m += 1) await put(`t${n}`, `p${n}-${m}`);
      }
      await sql(`UPDATE users SET last_seen_at = ${NOW}`);
      await round();
      expect([(await list("cid")).teams.length, (await table("cid")).length]).toEqual([listedTeams, listedTeams]);
      // A team below the last row is told its place.
      const shown = new Set((await table("cid")).map(({ teamId }) => teamId));
      const below = Array.from({ length: many }, (_, n) => n).find((n) => !shown.has(`t${n}`))!;
      expect((await standings(`p${below}-0`)).own).toMatchObject({ teamId: `t${below}`, place: many, rating: 1_000 });
    });
  });

  it("a name and a tag are free, or refused with the word founding would refuse them with", async () => {
    const owls = await found("ann");
    const say = async (name: string, tag: string) => {
      const answer = await free(new URLSearchParams({ name, tag }).toString());
      await pay("ben", TEAM_PRICE);
      const refusal = await press("ben", "create", { ...wish(name, tag) });
      const first = [answer.name, answer.tag].find((word) => word !== "free");
      expect(refusal).toEqual(first === undefined ? { teamId: expect.any(String), balance: expect.any(Number), isNew: true } : `409 ${first}`);
      return [answer.name, answer.tag];
    };
    expect(await say("night-owls", "FOX")).toEqual(["name_taken", "free"]);
    expect(await say("Foxes", "owl")).toEqual(["free", "tag_taken"]);
    expect(await say(" a ", "F1")).toEqual(["name_too_short", "tag_sign"]);
    expect(await say("Bad fox", "")).toEqual(["name_not_allowed", "tag_too_short"]);
    expect(await say("Fox\0es", "FOXES")).toEqual(["name_sign", "tag_too_long"]);
    expect(await say("Foxes", "FOX")).toEqual(["free", "free"]);
    // The name of a team that is gone is nobody's.
    await press("ann", "leave", { teamId: owls });
    expect(await free("name=Night+Owls&tag=OWL")).toEqual({ name: "free", tag: "free" });
    expect([await free("name=Bears"), await free("tag=fox"), await free("")]).toEqual([{ name: "free" }, { tag: "tag_taken" }, {}]);
  });

  describe("who asks, and how often", () => {
    const PATHS = ["mine", "history", "list", "table", "free?name=Foxes"];

    it("only an account is answered, but for a leader's link and the table; and nobody while Teams is switched off", async () => {
      await annsTeam();
      const code = await codeOf("ann");
      for (const path of PATHS.filter((one) => one !== "table")) for (const who of [null, "nobody"]) expect([path, (await send(who, "GET", `/teams/${path}`)).status]).toEqual([path, 401]);
      // A page whose log-in is over asks as a guest does.
      expect(await behindLink("nobody", code)).toEqual(await behindLink(null, code));
      expect([await standings("nobody"), await standings(null)]).toEqual([{ teams: [], own: null }, { teams: [], own: null }]);
      turned.isOn = false;
      for (const path of [...PATHS, `by-invite/${code}`]) for (const who of ["ann", null]) expect([path, await read(who, path, myTeamSchema)]).toEqual([path, "503 switched_off"]);
      expect(await press("ann", "seen", { ended: 1 })).toBe("503 switched_off");
    });

    it("guests are counted by their address, and accounts by themselves", async () => {
      await annsTeam();
      const code = await codeOf("ann");
      const isThere = { team: { name: "Night Owls" } };
      for (let n = 0; n < 10; n += 1) expect(await behindLink(null, code)).toMatchObject(isThere);
      expect([await behindLink(null, code), await behindLink("nobody", code)]).toEqual(["429 rate_limited", "429 rate_limited"]);
      expect([await behindLink(null, code, "203.0.113.2"), await behindLink("cid", code)]).toMatchObject([isThere, isThere]);
      // The table is counted apart: who has looked at links still sees it.
      const nobodys = { teams: [], own: null };
      for (let n = 0; n < 10; n += 1) expect(await standings(null)).toEqual(nobodys);
      expect([await standings(null), await standings(null, "203.0.113.2"), await standings("cid")]).toEqual(["429 rate_limited", nobodys, nobodys]);
      pass(60_000);
      expect(await behindLink(null, code)).toMatchObject(isThere);
      // A link is only read.
      expect(await press("cid", `by-invite/${code}`, {})).toBe("404 not_found");
    });

    it("reading is counted apart from doing: whoever has read too much can still answer those who ask", async () => {
      const teamId = await annsTeam();
      for (let n = 0; n < 1_200; n += 1) await send("ann", "GET", "/teams/history?before=x");
      for (const path of [...PATHS, "by-invite/NOBODY"]) expect([path, await read("ann", path, myTeamSchema)]).toEqual([path, "429 rate_limited"]);
      expect(await press("ann", "applications/answer", { teamId, player: NOBODY, accept: true })).toBe("409 gone");
      expect(await mine("ben")).toMatchObject({ role: "member" });
      pass(HOUR);
      expect(await mine("ann")).toMatchObject({ role: "leader" });
    });
  });

  it("however many teams, members, requests and rows there are, the database is asked the same number of questions", async () => {
    const questions = async (who: Name, path: string): Promise<[string, number]> => {
      turned.asked.length = 0;
      expect((await send(who, "GET", `/teams/${path}`)).status).toBe(200);
      return [path, turned.asked.length];
    };
    const all = async () => (tableIsOld(), [
      await questions("cid", "mine"), await questions("cid", "list"), await questions("cid", "table"), await questions("cid", "free?name=Foxes&tag=FOX"),
      await questions("cid", `by-invite/${await codeOf("ann")}`), await questions("ann", "mine"), await questions("ben", "mine"), await questions("ann", "history")
    ]);
    const teamId = await annsTeam();
    await seen("ann", NOW);
    await sql(`INSERT INTO team_ledger (id, team_id, delta, balance, reason, ref, member_id, by_id, created_at) VALUES ('first', @1, 1, 1, 'deposit', 'ref', @2, @2, 1)`, teamId, idOf("ben"));
    const weekBegins = () => sql(`INSERT INTO team_weeks (team_id, week, level, is_awake) SELECT id, '20270111', 0, 1 FROM teams WHERE true ON CONFLICT DO NOTHING`);
    const andItsMembers = () => sql(`INSERT INTO team_week_members (user_id, week, team_id) SELECT user_id, '20270111', team_id FROM team_members WHERE true ON CONFLICT DO NOTHING`);
    await weekBegins();
    await andItsMembers();
    const before = await all();

    const teams = [teamId];
    for (let n = 1; n < 10; n += 1) {
      await join(`f${n}`);
      teams.push(await found(`f${n}`, `Team ${String.fromCharCode(96 + n)}`, `T${String.fromCharCode(96 + n)}`));
    }
    for (const [n, team] of teams.entries()) {
      for (let m = n === 0 ? 2 : 1; m < 9; m += 1) await put(team, `m${n}-${m}`);
      await press("cid", "apply", { teamId: team });
      for (let m = 2; m < 9; m += 1) {
        await sql(`INSERT INTO team_requests (id, team_id, user_id, amount, reason, state, created_at) VALUES (@1, @2, @3, 5, 'The cup', 'open', @4)`, `r${n}-${m}`, team, idOf(`m${n}-${m}`), NOW);
        await sql(`INSERT INTO team_ledger (id, team_id, delta, balance, reason, ref, member_id, by_id, created_at) VALUES (@1, @2, 1, 1, 'deposit', 'ref', @3, @3, @4)`, `l${n}-${m}`, team, idOf(`m${n}-${m}`), NOW + m);
      }
    }
    for (let m = 2; m < 9; m += 1) await wear(`m0-${m}`, { frame: "frame.brushed-steel" });
    await sql(`UPDATE users SET last_seen_at = ${NOW}`);
    await weekBegins();
    await andItsMembers();
    tableIsOld();
    expect(await table("cid")).toHaveLength(10);
    const [cids, lists] = [await mine<Outsider>("cid"), await list("cid")];
    expect([cids.applied.length, lists.teams.length, (await mine<Mate>("ben")).requests.length, (await mine<Leader>("ann")).members.length]).toEqual([10, 10, 7, 9]);
    expect(await all()).toEqual(before);
    expect(Object.fromEntries(before)).toMatchObject({ list: 2, table: 4, history: 2 });
  });
});

it("a guest who only says that they come from elsewhere is counted by where they come from, unless a proxy says it", async () => {
  const lastOf = async (trust: { readonly trustProxy?: boolean }): Promise<number> => {
    const service = { behindLink: async () => ({ team: null }) } as unknown as TeamService;
    const auth = { resolveToken: async () => undefined };
    const accounts = { getProfileByKey: async () => undefined };
    const handler = createTeamHandler({ auth, service, chat: {} as TeamChat, lines: { wordsOf: async () => undefined }, translation: { translateFor: async () => "switched_off" as const }, accounts, isOn: () => true, webOrigins: [], clock: () => NOW, dev: false, ...trust });
    const server = createHealthHttpServer({ apiHandlers: [handler] });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    let status = 0;
    for (let n = 0; n < 11; n += 1) {
      ({ status } = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/teams/by-invite/ABCDEF`, { headers: { "x-forwarded-for": `203.0.113.${n}` } }));
    }
    await new Promise((resolve) => server.close(resolve));
    return status;
  };
  expect([await lastOf({}), await lastOf({ trustProxy: false }), await lastOf({ trustProxy: true })]).toEqual([429, 429, 200]);
});
