import { teamChatSchema, type KeptChat, type social } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { describeTeamsOverHttp, newPress, NOWHERE, type Name, type TeamPage } from "./teamWorld.js";

const DAY = 86_400_000;
const MINUTE = 60_000;

/** A message in a few words, with `!` where it is a notice, and then the numbers it brings: lines that are new, and requests that wait. */
function inShort(message: social.ServerMessage): string {
  const numbers = "unread" in message && message.unread !== undefined && "team" in message.unread ? ` ${message.unread.team}/${message.unread.teamRequests}` : "";
  const mark = "notice" in message && message.notice ? "!" : "";
  switch (message.type) {
    case "SOCIAL_STATE":
      return `state${numbers}`;
    case "SOCIAL_COINS":
      return `coins ${message.balance}`;
    case "SOCIAL_TEAM_LINE":
      return `${message.line.seq} ${message.line.kind}${"text" in message.line ? ` "${message.line.text}"` : ""}${mark}${numbers}`;
    case "SOCIAL_TEAM_REQUEST":
      return `request ${message.state}${"granted" in message ? ` ${message.granted}` : ""}${"answer" in message ? ` ${message.answer}` : ""}${mark}${numbers}`;
    case "SOCIAL_TEAM_CHANGED":
      return `${message.what}${message.applicant === null ? "" : ` ${message.applicant.name}`}${numbers}`;
    case "SOCIAL_TEAM_READ":
      return `read ${message.seq}${numbers}`;
    default:
      return message.type;
  }
}

describeTeamsOverHttp("the chat of a team", (world) => {
  const { turned, keyOf, press, send, ask, letIn, annsTeam, found, trust, play, pay, sql, come, go, settled, round, log, pass, join } = world;
  const say = (who: Name, teamId: string, text: string, pressId = newPress()) => press(who, "chat", { teamId, pressId, text });
  const answerTo = async (player: Name, teamId: string, accept: boolean) => press("ann", "applications/answer", { teamId, player: await keyOf(player), accept });
  const remove = async (teamId: string, player: Name) => press("ann", "remove", { teamId, player: await keyOf(player) });
  const readUpTo = (who: Name, teamId: string, seq: number) => press(who, "chat/read", { teamId, seq });
  const chatOf = async (who: Name): Promise<KeptChat | string> => {
    const response = await send(who, "GET", "/teams/chat");
    const answer: unknown = await response.json();
    return response.status === 200 ? teamChatSchema.parse(answer) : `${response.status} ${(answer as { error: string }).error}`;
  };
  /** What each of these pages has heard since it was last asked, when all is told. */
  const told = async (...pages: readonly TeamPage[]): Promise<readonly (readonly string[])[]> => {
    await settled();
    return pages.map((page) => page.heard().map(inShort));
  };

  afterEach(() => expect(log()).toEqual([]));

  describe("what a member writes", () => {
    let teamId: string;
    let [ann, ben, bensPhone, cid]: TeamPage[] = [];
    beforeEach(async () => {
      teamId = await annsTeam();
      [ann, ben, bensPhone, cid] = [await come("ann"), await come("ben"), await come("ben"), await come("cid")];
      // Ann has not read yet that Ben has joined.
      expect(await told(ann!, ben!, bensPhone!, cid!)).toEqual([["state 0/0"], ["state 0/0"], ["state 0/0"], ["state 0/0"]]);
    });

    it("comes to every page of every member at once, with the number of their unread lines, and to nobody else", async () => {
      const answer = await say("ben", teamId, "  Who plays tonight?  ");
      expect(answer).toMatchObject({ isNew: true, line: { seq: 3, kind: "text", author: { name: "ben" }, text: "Who plays tonight?" } });
      const own = ['3 text "Who plays tonight?" 0/0'];
      expect(await told(ann!, ben!, bensPhone!, cid!)).toEqual([['3 text "Who plays tonight?"! 1/0'], own, own, []]);
    });

    it("is told once, however often the press is sent, and in the order it was written", async () => {
      const once = newPress();
      const first = await say("ben", teamId, "Hello", once);
      expect(await say("ben", teamId, "Hello", once)).toEqual({ ...(first as object), isNew: false });
      await Promise.all([say("ann", teamId, "One"), say("ben", teamId, "Two"), say("ben", teamId, "Three")]);
      await settled();
      const lines = cid!.heard().concat(ann!.heard()).map((message) => (message.type === "SOCIAL_TEAM_LINE" ? message.line.seq : 0));
      expect(lines).toEqual([3, 4, 5, 6]);
    });

    it("has the words the game masks taken out, for the database too", async () => {
      expect(await say("ben", teamId, "A bad hand")).toMatchObject({ line: { text: "A **** hand" } });
      expect(await told(ann!)).toEqual([['3 text "A **** hand"! 1/0']]);
      expect(await sql(`SELECT text FROM team_messages WHERE kind = 'text'`)).toEqual([{ text: "A **** hand" }]);
    });

    it("is 1 to 200 characters, and nothing the database can not keep", async () => {
      expect(await say("ben", teamId, "a".repeat(200))).toMatchObject({ isNew: true });
      for (const text of ["", "   ", "a".repeat(201), "a\0b"]) expect(await say("ben", teamId, text)).toBe("400 invalid_input");
      for (const seq of [0, -1, 1.5, 2_147_483_648]) expect(await readUpTo("ben", teamId, seq)).toBe("400 invalid_input");
      expect((await told(ann!))[0]).toHaveLength(1);
    });

    it("keeps the pace of the lobby's chat: five at once, then one in two seconds, each member for themself", async () => {
      for (let n = 0; n < 5; n += 1) expect(await say("ben", teamId, `${n}`)).toMatchObject({ isNew: true });
      expect(await say("ben", teamId, "too many")).toBe("429 rate_limited");
      expect(await say("ann", teamId, "Slowly")).toMatchObject({ isNew: true });
      pass(1_999);
      expect(await say("ben", teamId, "too soon")).toBe("429 rate_limited");
      pass(1);
      expect(await say("ben", teamId, "Now")).toMatchObject({ isNew: true });
    });

    it("is read on one device, and all others of the same player know it; nobody else is told", async () => {
      await say("ann", teamId, "One");
      await say("ann", teamId, "Two");
      expect((await told(ann!, ben!, bensPhone!)).slice(1)).toEqual([['3 text "One"! 1/0', '4 text "Two"! 2/0'], ['3 text "One"! 1/0', '4 text "Two"! 2/0']]);
      expect(await readUpTo("ben", teamId, 3)).toEqual({ readSeq: 3 });
      expect(await told(ann!, ben!, bensPhone!)).toEqual([[], ["read 3 1/0"], ["read 3 1/0"]]);
      // Never back, and a line there is not yet nobody has read.
      expect([await readUpTo("ben", teamId, 1), await readUpTo("ben", teamId, 99)]).toEqual([{ readSeq: 3 }, { readSeq: 3 }]);
      expect(await readUpTo("ben", teamId, 4)).toEqual({ readSeq: 4 });
      expect(await told(ben!, bensPhone!)).toEqual([["read 4 0/0"], ["read 4 0/0"]]);
      // Nobody is looked for when there is nothing to tell.
      turned.asked.length = 0;
      expect(await readUpTo("ben", teamId, 4)).toEqual({ readSeq: 4 });
      await settled();
      expect(turned.asked.filter((question) => question.includes("AS waiting"))).toEqual([]);
      expect(await chatOf("ben")).toMatchObject({ teamId, readSeq: 4, lines: [{ seq: 1 }, { seq: 2 }, { seq: 3 }, { seq: 4 }] });
    });

    it("waits for who is away, and is counted when they come", async () => {
      [ben!, bensPhone!].forEach(go);
      pass(30_000);
      await say("ann", teamId, "Are you there?");
      expect(await told(ben!, bensPhone!)).toEqual([[], []]);
      const again = await come("ben");
      expect(await told(again)).toEqual([["state 1/0"]]);
      await say("ann", teamId, "Welcome back");
      expect(await told(again)).toEqual([['4 text "Welcome back"! 2/0']]);
    });

    it("costs no question who is to hear it when nobody is here", async () => {
      [ann!, ben!, bensPhone!, cid!].forEach(go);
      pass(30_000);
      turned.asked.length = 0;
      expect(await say("ben", teamId, "Anybody?")).toMatchObject({ isNew: true });
      await settled();
      expect(turned.asked.filter((question) => question.includes("AS waiting"))).toEqual([]);
    });

    it("is told with the next news if the database failed to say who is to hear it, and no word of it comes into the log", async () => {
      turned.broken = /AS waiting/u;
      expect(await say("ben", teamId, "Hello")).toMatchObject({ isNew: true });
      expect(await told(ann!)).toEqual([[]]);
      expect(log()).toEqual(["[teams] telling what is new in a team failed (Error 08006)"]);
      turned.broken = undefined;
      await say("ben", teamId, "Is it on?");
      expect(await told(ann!)).toEqual([['3 text "Hello"! 2/0', '4 text "Is it on?"! 2/0']]);
    });
  });

  describe("whoever is not in the team", () => {
    it("a member removed a second ago is refused, and hears no line any more", async () => {
      const teamId = await annsTeam();
      const [ben, bensPhone] = [await come("ben"), await come("ben")];
      expect(await say("ann", teamId, "Hello")).toMatchObject({ isNew: true });
      expect(await told(ben, bensPhone)).toEqual(Array(2).fill(["state 0/0", '3 text "Hello"! 1/0']));

      expect(await remove(teamId, "ben")).toEqual({ share: 0 });
      // That it happened is the last they hear.
      expect(await told(ben, bensPhone)).toEqual(Array(2).fill(["4 removed! 0/0", "self 0/0"]));
      expect(await say("ben", teamId, "Good bye")).toBe("409 not_member");
      expect(await readUpTo("ben", teamId, 4)).toBe("409 not_member");
      expect(await chatOf("ben")).toBe("409 not_member");
      expect(await say("ann", teamId, "Now I am alone")).toMatchObject({ isNew: true });
      expect(await told(ben, bensPhone)).toEqual([[], []]);
    });

    it("what was said in the moment a member was removed, and after, they do not hear", async () => {
      const teamId = await annsTeam();
      const [ann, ben] = [await come("ann"), await come("ben")];
      await told(ann, ben);
      // All of it is done before anything of it is told.
      const telling = settled();
      await Promise.all([remove(teamId, "ben"), telling]);
      await Promise.all([say("ann", teamId, "One"), say("ann", teamId, "Two")]);
      expect((await told(ben))[0]!.filter((news) => news.includes("text"))).toEqual([]);
    });

    it("nobody else can read, write or mark anything, nor learn whether there is such a team", async () => {
      const teamId = await annsTeam();
      for (const team of [teamId, NOWHERE]) {
        expect(await say("cid", team, "Let me in")).toBe("409 not_member");
        expect(await readUpTo("cid", team, 1)).toBe("409 not_member");
      }
      expect(await chatOf("cid")).toBe("409 not_member");
      expect((await send(null, "GET", "/teams/chat")).status).toBe(401);
      expect(await press(null, "chat", { teamId, pressId: newPress(), text: "Hello" })).toBe("401 unauthorized");
    });

    it("who left hears that they are out, the others that they left, and what they had asked for is over", async () => {
      const teamId = await annsTeam();
      const [ann, ben] = [await come("ann"), await come("ben")];
      await ask("ben", teamId, 40);
      expect(await told(ann, ben)).toEqual([["state 0/0", "3 request! 1/1"], ["state 0/0", "3 request 0/0"]]);
      expect(await press("ben", "leave", { teamId })).toEqual({ closed: false });
      const [anns, bens] = await told(ann, ben);
      expect(bens).toEqual(["self 0/0"]);
      expect(anns).toEqual(["4 left! 2/0", "request cancelled 2/0"]);
    });

    it("whose account is deleted is out for all others too: they read the name that has left, who leads now, and that nobody waits for the coins", async () => {
      const teamId = await annsTeam();
      await letIn("ann", teamId, "cid");
      const [ann, ben, cid] = [await come("ann"), await come("ben"), await come("cid")];
      await ask("ann", teamId, 40);
      await told(ann, ben, cid);
      expect(await world.deleteAccount("ann")).toBe("deleted");
      await settled();

      const [bens, cids] = [ben.heard(), cid.heard()];
      expect([ann.heard().map(inShort), bens.map(inShort), cids.map(inShort)]).toEqual([["self 0/0"], ["5 left! 3/0", "6 leader! 3/0", "self 3/0"], ["5 left! 3/0", "6 leader! 3/0"]]);
      expect(bens[0]).toMatchObject({ line: { kind: "left", player: { u: null, name: "ann" } } });
      // Whoever reads it later reads the same.
      const chat = (await chatOf("cid")) as KeptChat;
      expect(chat.lines).toContainEqual((bens[0] as { line: unknown }).line);
      const page = await (await send("ben", "GET", "/teams/mine")).json();
      expect(page).toMatchObject({ members: [{ player: { name: "ben" }, isLeader: true }, { player: { name: "cid" }, isLeader: false }] });
    });

    it("who waited to be let in and is deleted waits for the leader no longer", async () => {
      const teamId = await annsTeam();
      const ann = await come("ann");
      await press("cid", "apply", { teamId });
      expect(await told(ann)).toEqual([["state 0/0", "applications cid 0/1"]]);
      expect(await world.deleteAccount("cid")).toBe("deleted");
      expect(await told(ann)).toEqual([["applications 0/0"]]);
    });

    it("whose account a running cup holds is told to nobody", async () => {
      const teamId = await annsTeam();
      const [ann, ben] = [await come("ann"), await come("ben")];
      await told(ann, ben);
      await sql(`INSERT INTO cups (id, game, local_start, tz, starts_at, state, stage_idx, entry_fee, guarantee, seed, seed_commit) VALUES ('cup', 'poker', '2026-12-19T10:00', 'Europe/Riga', 1, 'running', 0, 20000, 0, 'aa', 'bb')`);
      await sql(`INSERT INTO cup_entries (cup_id, user_id, attempt, state) VALUES ('cup', 'account-ann', 1, 'checked_in')`);
      expect(await world.deleteAccount("ann")).toBe("in_cup");
      expect([await told(ann, ben), await sql(`SELECT leader_id FROM teams WHERE id = @1`, teamId)]).toEqual([[[], []], [{ leader_id: "account-ann" }]]);
    });
  });

  describe("who joins", () => {
    it("the leader hears who asks, and how many wait; who is let in hears it, reads what was said, and has nothing unread", async () => {
      const teamId = await annsTeam();
      const [ann, ben, cid, cidsPhone] = [await come("ann"), await come("ben"), await come("cid"), await come("cid")];
      await say("ann", teamId, "Before");
      await told(ann, ben, cid, cidsPhone);
      await press("cid", "apply", { teamId });
      expect(await told(ann, ben, cid, cidsPhone)).toEqual([["applications cid 0/1"], [], ["self 0/0"], ["self 0/0"]]);
      expect(await answerTo("cid", teamId, true)).toEqual({ isNew: true });
      const joined = ["4 joined! 0/0", "self 0/0"];
      expect(await told(ann, ben, cid, cidsPhone)).toEqual([["4 joined! 0/0"], ["4 joined! 2/0"], joined, joined]);
      expect(await chatOf("cid")).toMatchObject({ readSeq: 4, lines: [{ kind: "created" }, { kind: "joined" }, { text: "Before" }, { kind: "joined" }] });
      await say("ben", teamId, "Welcome");
      expect(await told(cid)).toEqual([['5 text "Welcome"! 1/0']]);
    });

    it("who is refused, or asks no more, hears it on every device, and waits for the leader no longer", async () => {
      const teamId = await annsTeam();
      const [ann, ben, cid] = [await come("ann"), await come("ben"), await come("cid")];
      await told(ann, ben, cid);
      await press("cid", "apply", { teamId });
      await settled();
      await press("cid", "apply/cancel", { teamId });
      expect(await told(ann, ben, cid)).toEqual([["applications cid 0/1", "applications 0/0"], [], ["self 0/0", "self 0/0"]]);
      await press("cid", "apply", { teamId });
      await settled();
      await answerTo("cid", teamId, false);
      expect(await told(ann, ben, cid)).toEqual([["applications cid 0/1", "applications 0/0"], [], ["self 0/0", "self 0/0"]]);
    });

    it("a team they had asked too is told that they wait there no more, whether another takes them or they found one", async () => {
      const teamId = await annsTeam();
      for (const name of ["dan", "eve"]) await join(name);
      const other = await found("dan", "Foxes", "FOX");
      const dan = await come("dan");
      for (const name of ["cid", "eve"]) {
        await press(name, "apply", { teamId: other });
        // The number that wait is counted as the news go out, which is after the answer to the press.
        await settled();
      }
      await letIn("ann", teamId, "cid");
      expect(await told(dan)).toEqual([["state 0/0", "applications cid 0/1", "applications eve 0/2", "applications 0/1"]]);
      await found("eve", "Hawks", "HWK");
      expect(await told(dan)).toEqual([["applications 0/0"]]);
    });

    it("a question nobody has answered for a week is over for both", async () => {
      const teamId = await annsTeam();
      const [ann, cid] = [await come("ann"), await come("cid")];
      await press("cid", "apply", { teamId });
      expect(await told(ann, cid)).toEqual([["state 0/0", "applications cid 0/1"], ["state 0/0", "self 0/0"]]);
      pass(7 * DAY);
      await round();
      expect(await told(ann, cid)).toEqual([["applications 0/0"], ["self 0/0"]]);
    });

    it("who has read on one device that they were refused, or how it ended with their team, need not on another", async () => {
      const teamId = await annsTeam();
      const [ben, cid] = [await come("ben"), await come("cid")];
      await press("cid", "apply", { teamId });
      await answerTo("cid", teamId, false);
      await remove(teamId, "ben");
      await told(ben, cid);
      expect(await press("cid", "apply/read", { teamId })).toEqual({ read: true });
      expect(await press("ben", "seen", { ended: world.now() })).toEqual({ read: true });
      expect(await told(ben, cid)).toEqual([["self 0/0"], ["self 0/0"]]);
    });

    it("who founds a team hears so on their other devices", async () => {
      const ann = await come("ann");
      const teamId = await found("ann");
      expect(await told(ann)).toEqual([["state 0/0", "coins 0", "1 created 0/0", "self 0/0"]]);
      await say("ann", teamId, "Hello");
      expect(await told(ann)).toEqual([['2 text "Hello" 0/0']]);
    });
  });

  describe("coins", () => {
    let teamId: string;
    let [ann, ben, cid]: TeamPage[] = [];
    beforeEach(async () => {
      teamId = await annsTeam();
      await letIn("ann", teamId, "cid");
      for (const name of ["ann", "ben", "cid"]) await readUpTo(name, teamId, 3);
      [ann, ben, cid] = [await come("ann"), await come("ben"), await come("cid")];
      await told(ann, ben, cid);
    });

    it("a request goes to all, the notice to the leader; why it was declined is told to who asked alone", async () => {
      const requestId = await ask("ben", teamId, 40);
      expect(await told(ann!, ben!, cid!)).toEqual([["4 request! 1/1"], ["4 request 0/0"], ["4 request 1/0"]]);
      expect(await press("ann", "decline", { teamId, requestId, reason: "Next week" })).toEqual({ isNew: true });
      expect(await told(ann!, ben!, cid!)).toEqual([
        ["5 declined 1/0", "request declined null 1/0"],
        ["5 declined! 0/0", "request declined Next week 0/0"],
        ["5 declined 2/0", "request declined null 2/0"]
      ]);
      expect(JSON.stringify([await chatOf("ann"), await chatOf("cid")])).not.toContain("Next week");
    });

    it("a request that is granted, taken back or too old changes on every page", async () => {
      const requestId = await ask("ben", teamId, 40);
      expect(await press("ann", "grant", { teamId, items: [{ requestId, amount: 30 }] })).toEqual({ isNew: true });
      expect((await told(ann!, ben!, cid!)).map((news) => news.slice(1))).toEqual([
        ["5 granted 1/0", "request approved 30 1/0"],
        ["coins 30", "5 granted! 0/0", "request approved 30 0/0"],
        ["5 granted 2/0", "request approved 30 2/0"]
      ]);
      await press("ben", "request/cancel", { teamId, requestId: await ask("ben", teamId, 40) });
      expect((await told(ann!, ben!, cid!)).map((news) => news.at(-1))).toEqual(["request cancelled 2/0", "request cancelled 0/0", "request cancelled 3/0"]);
      await ask("ben", teamId, 40);
      await told(ann!, ben!, cid!);
      pass(7 * DAY);
      await round();
      const [anns, bens, cids] = await told(ann!, ben!, cid!);
      expect([anns, bens, cids]).toEqual([["request expired 3/0"], ["request expired! 0/0"], ["request expired 4/0"]]);
    });

    it("what a member puts into the bank or the crystal, and the level it brings, is told to all, and once; only of the crystal it is a notice", async () => {
      await trust("ben");
      await pay("ben", 1_000_010);
      const put = async (deed: string, amount: number) => {
        const coins = { teamId, pressId: newPress(), amount };
        for (const isNew of [true, false]) expect(await press("ben", deed, coins)).toMatchObject({ isNew });
        const [anns, bens, cids] = await told(ann!, ben!, cid!);
        // The purse is told by itself, before or after the lines.
        const isPurse = (news: string) => news.startsWith("coins ");
        return [anns, bens!.filter((news) => !isPurse(news)), cids, new Set(bens!.filter(isPurse))];
      };
      expect(await put("deposit", 10)).toEqual([["4 deposit 1/0"], ["4 deposit 0/0"], ["4 deposit 1/0"], new Set(["coins 1000000"])]);
      const all = ["5 invested! 3/0", "6 level! 3/0"];
      expect(await put("invest", 1_000_000)).toEqual([all, ["5 invested! 1/0", "6 level! 1/0"], all, new Set(["coins 0"])]);
    });

    it("what the crystal pays for a day is in no line: the pages of all are told that the bank has changed, and who has seen it hears so on every page", async () => {
      await sql(`UPDATE teams SET level = 10, invested = 96000000, played_days = 90`);
      await play("ben");
      pass(DAY);
      for (let again = 0; again < 2; again += 1) {
        await round();
        // And that a box may be there: nobody has been given anything back for the level yet.
        expect(await told(ann!, ben!, cid!)).toEqual(again === 0 ? Array(3).fill(["bank 0/0", "SOCIAL_PARCEL"]) : [[], [], []]);
      }
      const bensPhone = await come("ben");
      await told(ann!, ben!, cid!, bensPhone);
      expect(await press("ben", "seen", { teamId, day: "20270115" })).toEqual({ read: true });
      expect(await told(ann!, ben!, cid!, bensPhone)).toEqual([[], ["self 0/0"], [], ["self 0/0"]]);
      expect(await press("ben", "seen", { teamId, level: 10 })).toEqual({ read: true });
      expect(await told(ann!, ben!, cid!, bensPhone)).toEqual([[], ["self 0/0"], [], ["self 0/0"]]);
    });

    it("what a level gives back is in no line either: every page of all looks for a box, also that of who leaves as the level comes with the day", async () => {
      await trust("ben");
      await pay("ben", 1_000_000);
      await sql(`UPDATE teams SET level = 4, back_level = 0, invested = 95000000, played_days = 20`);
      expect(await press("ben", "invest", { teamId, pressId: newPress(), amount: 1_000_000 })).toMatchObject({ isNew: true });
      await play("ann");
      pass(DAY);
      expect((await told(ann!, ben!, cid!)).flat().filter((news) => news === "SOCIAL_PARCEL")).toEqual([]);
      expect(await press("ben", "leave", { teamId })).toEqual({ closed: false });
      expect((await told(ann!, ben!, cid!)).map((news) => news.filter((one) => one === "SOCIAL_PARCEL"))).toEqual(Array(3).fill(["SOCIAL_PARCEL"]));
      expect(await sql(`SELECT user_id, params FROM parcels`)).toEqual([{ user_id: "account-ben", params: expect.anything() }]);
      await round();
      expect((await told(ann!, ben!, cid!)).flat().filter((news) => news === "SOCIAL_PARCEL")).toEqual([]);
    });

    it("what the leader gives to each is a notice for all others, and new to all but the leader", async () => {
      expect(await press("ann", "give", { teamId, pressId: newPress(), amount: 10, player: null })).toEqual({ isNew: true });
      expect(await told(ann!, ben!, cid!)).toEqual([["coins 10", "4 gaveEach 0/0"], ["coins 10", "4 gaveEach! 1/0"], ["coins 10", "4 gaveEach! 1/0"]]);
      expect(await press("ann", "give", { teamId, pressId: newPress(), amount: 10, player: await keyOf("ben") })).toEqual({ isNew: true });
      expect(await told(ann!, ben!, cid!)).toEqual([["5 granted 0/0"], ["coins 20", "5 granted! 1/0"], ["5 granted 2/0"]]);
    });
  });

  describe("who leads", () => {
    it("a leader away for ten days is replaced when a member comes", async () => {
      const teamId = await annsTeam();
      await sql(`UPDATE users SET last_seen_at = @1`, world.now());
      pass(10 * DAY + MINUTE);
      const [cid, ben] = [await come("cid"), await come("ben")];
      expect(await told(ben, cid)).toEqual([["state 0/0", "3 leader! 0/0", "self 0/0"], ["state 0/0"]]);
      expect(await sql(`SELECT leader_id FROM teams WHERE id = @1`, teamId)).toEqual([{ leader_id: "account-ben" }]);
    });

    it("just after a start nobody counts as away, and nobody who comes back then costs a look at the leader", async () => {
      const teamId = await annsTeam();
      await sql(`UPDATE users SET last_seen_at = @1`, world.now() - 11 * DAY);
      turned.asked.length = 0;
      const ben = await come("ben");
      expect(await told(ben)).toEqual([["state 0/0"]]);
      expect(turned.asked.filter((question) => question.includes("SELECT t.id, t.leader_id"))).toEqual([]);
      expect(await sql(`SELECT leader_id FROM teams WHERE id = @1`, teamId)).toEqual([{ leader_id: "account-ann" }]);
    });

    it("whoever is made leader hears it, and what waits for them; who was it, that nothing does", async () => {
      const teamId = await annsTeam();
      const [ann, ben] = [await come("ann"), await come("ben")];
      await press("cid", "apply", { teamId });
      await told(ann, ben);
      expect(await press("ann", "leader", { teamId, player: await keyOf("ben") })).toEqual({ isNew: true });
      expect(await told(ann, ben)).toEqual([["3 leader! 0/0", "self 0/0"], ["3 leader! 0/1", "self 0/1"]]);
    });
  });

  describe("the end of a team", () => {
    it("is told when it is decided, when it is called off, and on the day", async () => {
      const teamId = await annsTeam();
      const [ann, ben] = [await come("ann"), await come("ben")];
      await told(ann, ben);
      expect(await press("ann", "disband", { teamId, on: true })).toEqual({ isNew: true });
      expect(await press("ann", "disband", { teamId, on: false })).toEqual({ isNew: true });
      expect(await told(ann, ben)).toEqual([["3 disband 0/0", "4 kept 0/0"], ["3 disband! 1/0", "4 kept! 2/0"]]);
      await press("ann", "disband", { teamId, on: true });
      await told(ann, ben);
      pass(7 * DAY);
      await round();
      // Whether the last days have brought a level nobody can say any more: they look whether a box is there.
      expect(await told(ann, ben)).toEqual([["coins 500", "self 0/0", "SOCIAL_PARCEL"], ["coins 500", "self 0/0", "SOCIAL_PARCEL"]]);
      expect(await say("ben", teamId, "Is it over?")).toBe("409 not_member");
    });

    it("a member who saves the team keeps it with the others, and who had disbanded it is out", async () => {
      const teamId = await annsTeam();
      await letIn("ann", teamId, "cid");
      await press("ann", "disband", { teamId, on: true });
      const [ann, ben, cid] = [await come("ann"), await come("ben"), await come("cid")];
      await told(ann, ben, cid);
      expect(await press("ben", "keep", { teamId })).toEqual({ isNew: true });
      const [anns, bens, cids] = await told(ann, ben, cid);
      expect(anns).toEqual(["self 0/0"]);
      expect(cids).toEqual(["5 kept! 4/0", "6 left! 4/0", "7 leader! 4/0"]);
      expect([bens!.at(-1), bens!.some((news) => news.startsWith("5 kept "))]).toEqual([expect.stringMatching(/^self /u), true]);
      await say("ben", teamId, "We go on");
      expect((await told(ann, cid)).map((news) => news.length)).toEqual([0, 1]);
    });
  });

  describe("team mates", () => {
    const changesOf = async (page: TeamPage, length: number): Promise<readonly string[]> => {
      const changes: string[] = [];
      await expect.poll(() => changes.push(...page.presence().map(({ u, online, friend }) => `${u} ${online} ${friend}`))).toBeGreaterThanOrEqual(length);
      return changes;
    };

    it("see each other online from the moment one joins until one is out", async () => {
      const teamId = await annsTeam();
      const [ann, cid] = [await come("ann"), await come("cid")];
      const [annsKey, bensKey, cidsKey] = [await keyOf("ann"), await keyOf("ben"), await keyOf("cid")];
      const ben = await come("ben");
      expect(await changesOf(ann, 1)).toEqual([`${bensKey} true false`]);
      expect(ben.heard()[0]).toMatchObject({ type: "SOCIAL_STATE", online: [{ u: annsKey, friend: false, online: true }] });
      await letIn("ann", teamId, "cid");
      expect(await changesOf(ann, 1)).toEqual([`${cidsKey} true false`]);
      expect(new Set(await changesOf(cid, 2))).toEqual(new Set([`${annsKey} true false`, `${bensKey} true false`]));
      await changesOf(ben, 1);
      await remove(teamId, "cid");
      expect(await changesOf(ann, 1)).toEqual([`${cidsKey} false false`]);
      expect(new Set(await changesOf(cid, 2))).toEqual(new Set([`${annsKey} false false`, `${bensKey} false false`]));
    });
  });
});
