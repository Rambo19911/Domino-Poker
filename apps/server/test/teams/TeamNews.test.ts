import type { social } from "@domino-poker/shared";
import { beforeEach, describe, expect, it } from "vitest";

import type { ChatNews } from "../../src/storage/TeamChatStore.js";
import type { Hearer } from "../../src/storage/TeamStore.js";
import { TeamNews, type Happened, type TeamWire } from "../../src/teams/TeamNews.js";
import { publicKeyOf } from "../cup/keys.js";

const inShort = (message: social.ServerMessage): string => {
  if (message.type === "SOCIAL_TEAM_LINE") return `${message.line.seq}`;
  if (message.type === "SOCIAL_TEAM_REQUEST") return `${message.requestId} ${message.state}`;
  return message.type === "SOCIAL_TEAM_CHANGED" ? `${message.what} ${message.applicant?.name ?? ""}`.trim() : message.type;
};

/** What is told to whom is proved with a database in `teamChat.test.ts`; here is only what a database can not be made to do on time. */
describe("TeamNews", () => {
  /** The one team, as the database has it: whoever is in it, and how many lines there are. */
  let members: string[];
  let lastSeq: number;
  /** The last of the crystal's levels that has given its members something back. */
  let backLevel: number;
  let online: Set<string>;
  let heard: string[];
  let asked: string[];
  let logged: string[];
  /** Where it was looked what crest is worn, and how much the pages had heard by then. */
  let looked: string[];
  let isWornBroken: boolean;
  /** Done before the next question is answered, once. */
  let meanwhile: (() => void) | undefined;

  beforeEach(() => {
    [members, lastSeq, backLevel, online, heard, asked, logged, meanwhile] = [["ann", "ben"], 5, 5, new Set(["ann", "ben"]), [], [], [], undefined];
    [looked, isWornBroken] = [[], false];
  });

  const hearer = (userId: string): Hearer => ({ userId, teamId: "owls", isLeader: userId === "ann", lastSeq, readSeq: 5, backLevel, unread: { team: lastSeq - 5, teamRequests: 0 } });
  const lines = (after: number, upTo: number): ChatNews["lines"] =>
    Array.from({ length: upTo - after }, (_, n) => ({ line: { seq: after + 1 + n, at: 1, kind: "level", level: 1 }, authorId: null, byId: null }));
  const answer = async <T>(what: string, value: () => T): Promise<T> => {
    asked.push(what);
    const answered = value();
    await Promise.resolve();
    const now = meanwhile;
    meanwhile = undefined;
    now?.();
    return answered;
  };
  const start = (server = "", wire?: TeamWire) =>
    new TeamNews({
      teams: {
        hearers: () => answer("hearers", () => members.map(hearer)),
        hearer: (userId) => answer("hearer", () => (members.includes(userId) ? hearer(userId) : undefined)),
        applicants: async () => [{ userId: "cid", publicKey: publicKeyOf("cid"), name: "Cid", avatar: "avatar-01" }]
      },
      chat: {
        news: (_, { after, upTo }, requestIds) =>
          answer("news", () => ({ lines: lines(after, upTo), ended: requestIds.map((requestId) => ({ requestId, state: "cancelled", granted: null, answer: null, askerId: "ben" })) }))
      },
      hub: {
        isOnline: (userId) => online.has(userId),
        circleChanged: (userId) => heard.push(`${server}${userId}: circle`),
        toUser: (userId, message) => heard.push(`${server}${userId}: ${inShort(message)}`)
      },
      worn: {
        look: async (teamId) => {
          looked.push(`${teamId ?? "all"} after ${heard.length}`);
          if (isWornBroken) throw new Error("SECRET-IN-MESSAGE");
        }
      },
      wire, clock: () => 1, log: (line) => logged.push(line)
    });
  const write = (news: TeamNews): void => {
    lastSeq += 1;
    news.tell({ teamId: "owls", isTalk: true });
  };

  it("a line that is written just before what waits for a member is asked for again, in the same stay, is told all the same", async () => {
    const news = start();
    expect(await news.comes("ben")).toEqual({ team: 0, teamRequests: 0 });
    // It is in the database, and its server has not said so yet.
    lastSeq += 1;
    expect(await news.comes("ben")).toEqual({ team: 0, teamRequests: 0 });
    news.tell({ teamId: "owls" });
    await news.settled();
    expect(heard).toEqual(["ben: 6"]);
    news.goes("ben");
    expect(await news.comes("ben")).toEqual({ team: 1, teamRequests: 0 });
  });

  it("looks what crest is worn before it tells of a deed, for a page asks then; not for what is only said, and pages are told also when it fails", async () => {
    const news = start();
    await news.comes("ben");
    write(news);
    await news.settled();
    expect([heard, looked]).toEqual([["ben: 6"], []]);
    for (isWornBroken of [false, true]) {
      lastSeq += 1;
      news.tell({ teamId: "owls" });
      await news.settled();
    }
    expect([heard, looked]).toEqual([["ben: 6", "ben: 7", "ben: 8"], ["owls after 1", "owls after 2"]]);
    expect(logged).toEqual(["[teams] looking what crest is worn failed (Error)"]);
  });

  it("looks for every deed, also for one that comes while another is waited for: that look may have begun before it", async () => {
    const news = start();
    for (let n = 0; n < 3; n += 1) news.tell({ teamId: "owls" });
    await news.settled();
    expect(looked).toHaveLength(3);
  });

  it("many lines at once cost the questions of a few, and each is told once and in order", async () => {
    const news = start();
    await news.comes("ben");
    asked.length = 0;
    for (let n = 0; n < 50; n += 1) write(news);
    await news.settled();
    expect(heard).toEqual(Array.from({ length: 50 }, (_, n) => `ben: ${n + 6}`));
    expect(asked).toEqual(["hearers", "news"]);
  });

  it("a line written while the database says who is to hear is told in the next turn", async () => {
    const news = start();
    await news.comes("ben");
    meanwhile = () => write(news);
    write(news);
    await news.settled();
    expect(heard).toEqual(["ben: 6", "ben: 7"]);
  });

  it("whoever is removed while the news are on their way hears no line that was not there when it was asked who is in the team", async () => {
    const news = start();
    await news.comes("ben");
    meanwhile = () => {
      members = ["ann"];
      write(news);
    };
    write(news);
    await news.settled();
    expect(heard).toEqual(["ben: 6", "ben: self", "ben: circle"]);
  });

  it("what is more than new lines is told too when the team is looked at soon in any case", async () => {
    const news = start();
    for (const name of ["ann", "ben"]) await news.comes(name);
    write(news);
    news.tell({ teamId: "owls", ended: ["r1"] });
    news.tell({ teamId: "owls", applicant: "cid" });
    news.tell({ teamId: "owls", outside: ["dan"] });
    news.tell({ teamId: "owls", isPaid: true });
    await news.settled();
    expect(heard).toEqual(["ann: 6", "ben: 6", "ann: r1 cancelled", "ben: r1 cancelled", "ann: applications Cid", "dan: self", "ann: bank", "ben: bank"]);
  });

  it("each is told what is new to them, and nothing twice: two who came at different times", async () => {
    const news = start();
    await news.comes("ann");
    // Written, and not told yet: in the numbers Ben is given it is counted already.
    lastSeq += 1;
    await news.comes("ben");
    write(news);
    await news.settled();
    expect(heard).toEqual(["ann: 6", "ann: 7", "ben: 7"]);
  });

  it("asks for no lines when there are none, nor when nobody is in the team any more", async () => {
    const news = start();
    await news.comes("ben");
    asked.length = 0;
    news.tell({ teamId: "owls" });
    await news.settled();
    members = [];
    news.tell({ teamId: "owls" });
    await news.settled();
    expect([asked, heard]).toEqual([["hearers", "hearers"], ["ben: self", "ben: SOCIAL_PARCEL", "ben: circle"]]);
  });

  it("whoever is in the team when a level gives something back looks for a box, once, whatever else was told with it; who comes after it knows already", async () => {
    const news = start();
    await news.comes("ann");
    backLevel = 10;
    write(news);
    await news.settled();
    expect(heard.splice(0)).toEqual(["ann: 6", "ann: SOCIAL_PARCEL"]);
    await news.comes("ben");
    write(news);
    news.tell({ teamId: "owls", isPaid: true });
    await news.settled();
    expect(heard).toEqual(["ann: 7", "ben: 7", "ann: bank", "ben: bank"]);
  });

  it("so does who is out of it by the time the news are read: the level may have come with their going. Nobody can tell of a team in which nobody is", async () => {
    const news = start();
    for (const name of ["ann", "ben"]) await news.comes(name);
    [members, backLevel] = [["ann"], 10];
    news.tell({ teamId: "owls", moved: ["ben"] });
    await news.settled();
    expect(heard.splice(0)).toEqual(["ben: circle", "ann: SOCIAL_PARCEL", "ben: self", "ben: SOCIAL_PARCEL"]);
    members = [];
    news.tell({ teamId: "owls", moved: ["ann"] });
    await news.settled();
    expect(heard).toEqual(["ann: circle", "ann: self", "ann: SOCIAL_PARCEL"]);
  });

  it("asks nothing when nobody is here, and for no lines when nobody of the team is", async () => {
    const news = start();
    write(news);
    await news.settled();
    expect(asked).toEqual([]);
    online.add("cid");
    await news.comes("cid");
    write(news);
    await news.settled();
    expect(asked).toEqual(["hearer", "hearers"]);
  });

  it("whoever goes before it is known what waits for them is told nothing", async () => {
    const news = start();
    const coming = news.comes("ben");
    online.delete("ben");
    news.goes("ben");
    await coming;
    write(news);
    await news.settled();
    expect(heard).toEqual([]);
  });

  it.each([["a member", ["ann", "ben"]], ["who is out of the team by then", ["ann"]]])("%s who goes while the lines are read is forgotten, and asked for anew as they come again", async (_, left) => {
    const news = start();
    await news.comes("ben");
    members = left;
    // Not at the first question, who is in the team: at the next.
    meanwhile = () => (meanwhile = () => news.goes("ben"));
    write(news);
    await news.settled();
    expect(heard.filter((news) => news !== "ben: circle")).toEqual([]);
    asked.length = 0;
    await news.comes("ben");
    expect(asked).toEqual(["hearer"]);
  });

  it("after the end it tells nothing and asks nothing", async () => {
    const news = start();
    await news.comes("ben");
    write(news);
    await news.stop();
    expect(heard).toEqual(["ben: 6"]);
    write(news);
    await news.settled();
    expect(heard).toEqual(["ben: 6"]);
  });

  describe("with two servers", () => {
    /** The ways between them, by the server that listens. */
    let ways: { hear: (what: Happened) => void; lost: () => void }[];
    let isCut: boolean;
    const wire = (mine: number): TeamWire => ({
      send: (what) => ways.forEach(({ hear }, n) => n !== mine && !isCut && hear(what)),
      start: (hear, lost) => void (ways[mine] = { hear, lost }),
      stop: async () => undefined
    });
    let [first, second]: TeamNews[] = [];
    beforeEach(async () => {
      [ways, isCut] = [[], false];
      [first, second] = [start("1 ", wire(0)), start("2 ", wire(1))];
      await first.comes("ann");
      await second.comes("ben");
    });

    it("what is done at one is told at the other, once, and not sent on", async () => {
      write(first!);
      await Promise.all([first!.settled(), second!.settled()]);
      expect(new Set(heard)).toEqual(new Set(["1 ann: 6", "2 ben: 6"]));
      expect(heard).toHaveLength(2);
    });

    it("whoever one puts out of the team is out at the other: the circle at once, the lines from then on", async () => {
      members = ["ann"];
      lastSeq += 1;
      first!.tell({ teamId: "owls", moved: ["ben"] });
      expect(heard).toEqual(["2 ben: circle", "1 ben: circle"]);
      write(first!);
      await Promise.all([first!.settled(), second!.settled()]);
      expect(heard.filter((news) => news.startsWith("2 "))).toEqual(["2 ben: circle", "2 ben: self"]);
    });

    it("what a level gives back is told by both, whichever paid it", async () => {
      backLevel = 10;
      first!.tell({ teamId: "owls" });
      await Promise.all([first!.settled(), second!.settled()]);
      expect([...heard].sort()).toEqual(["1 ann: SOCIAL_PARCEL", "2 ben: SOCIAL_PARCEL"]);
    });

    it("what was not heard while the way was cut is told when it is there again", async () => {
      // Somebody who is in no team is there too.
      online.add("cid");
      await second!.comes("cid");
      isCut = true;
      write(first!);
      await Promise.all([first!.settled(), second!.settled()]);
      expect(heard).toEqual(["1 ann: 6"]);
      ways[1]!.lost();
      await second!.settled();
      expect(heard).toEqual(["1 ann: 6", "2 ben: 6"]);
    });
  });
});
