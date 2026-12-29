import { myTeamSchema, teamBehindLinkSchema, teamListSchema, type MyTeam, type social, type TeamBehindLink, type TeamList } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { isTeamNews, teamState, type AllHeard, type Guest, type Heard, type Leader, type Member, type Offer, type Outside } from "../../lib/teams/model";
import { keyOf } from "../publicKey";
import { asLeader, asMember, FULL, inDays, NOW, outside, person, toJoin, wants } from "./answers";

const [ANN, BEN] = [keyOf("Ann"), keyOf("Ben")];
const heard = <Said>(said: Said | null, hasFailed = false): Heard<Said> => ({ said, hasFailed });
const NOTHING: AllHeard = { mine: heard<MyTeam>(null), list: heard<TeamList>(null), link: null };
const listOf = (teams: TeamList["teams"], more: Partial<TeamList> = {}): Heard<TeamList> => heard({ teams, isAnyTeam: teams.length > 0, joinAnotherFrom: null, ...more });
const linkTo = (team: TeamBehindLink["team"]): Heard<TeamBehindLink> => heard({ team });

const guest = (link: AllHeard["link"]) => teamState(null, { ...NOTHING, link }, NOW) as Guest;
const without = (mine: MyTeam, more: Partial<AllHeard> = {}, now = NOW) => teamState(BEN, { ...NOTHING, list: listOf([]), mine: heard(mine), ...more }, now) as Outside;
const member = (mine: MyTeam, now = NOW) => teamState(BEN, { ...NOTHING, mine: heard(mine) }, now) as Member;
const leader = (mine: MyTeam, now = NOW) => teamState(ANN, { ...NOTHING, mine: heard(mine) }, now) as Leader;
/** Each team by its name, and what stands beside it. */
const offers = (teams: readonly Offer[]) => teams.map((team) => [team.name, team.standing === "waits" ? team.days : team.standing]);
const listed = ({ list }: Outside) => {
  if (typeof list === "string") throw new Error(`the list is ${list}`);
  return list;
};

describe("before anything is known", () => {
  it("it is asked, and a question without an answer has failed", () => {
    expect(teamState(undefined, NOTHING, NOW)).toEqual({ role: "asking" });
    expect(teamState(BEN, NOTHING, NOW)).toEqual({ role: "asking" });
    expect(teamState(BEN, { ...NOTHING, mine: heard<MyTeam>(null, true) }, NOW)).toEqual({ role: "failed" });
  });

  it("nobody is taken for a guest while it is not known who plays, whatever else is known", () => {
    expect(teamState(undefined, { ...NOTHING, mine: heard<MyTeam>(asMember()), link: linkTo(toJoin("Foxes")) }, NOW)).toEqual({ role: "asking" });
  });

  it("what is known stays when a later question fails", () => {
    expect(teamState(BEN, { ...NOTHING, mine: heard<MyTeam>(asMember(), true) }, NOW).role).toBe("member");
    expect(without(outside(), { list: { ...listOf([toJoin("Foxes")]), hasFailed: true } }).list).toMatchObject({ teams: [{ name: "Foxes" }] });
  });
});

describe("a guest", () => {
  it("has the link they came by, or nothing, and nothing of an account that was here before", () => {
    expect(teamState(null, { mine: heard<MyTeam>(asLeader()), list: listOf([toJoin("Foxes")]), link: null }, NOW)).toEqual({ role: "guest", link: null });
    expect(guest(linkTo(toJoin("Foxes")))).toEqual({ role: "guest", link: { ...toJoin("Foxes"), standing: "free" } });
  });

  it("hears of a link that is asked, unanswered, or leads to no team", () => {
    expect([guest(heard<TeamBehindLink>(null)).link, guest(heard<TeamBehindLink>(null, true)).link, guest(linkTo(null)).link]).toEqual(["asking", "failed", "gone"]);
  });
});

describe("an account without a team", () => {
  it("sees the teams one can join", () => {
    expect(without(outside(), { list: listOf([toJoin("Foxes"), toJoin("Wolves")]) })).toEqual({
      role: "none",
      ended: null,
      refusedBy: [],
      link: null,
      asked: [],
      list: { teams: [{ ...toJoin("Foxes"), standing: "free" }, { ...toJoin("Wolves"), standing: "free" }], empty: null, waits: null }
    });
    expect([without(outside(), { list: heard<TeamList>(null) }).list, without(outside(), { list: heard<TeamList>(null, true) }).list]).toEqual(["asking", "failed"]);
  });

  it("is told of an empty list why it is empty: there is no team yet, or none has a place", () => {
    expect(listed(without(outside(), { list: listOf([], { isAnyTeam: false }) })).empty).toBe("noneYet");
    expect(listed(without(outside(), { list: listOf([], { isAnyTeam: true }) })).empty).toBe("noPlace");
  });

  it("who has applied sees each of those teams once, and not that the others are full when only they are in the list", () => {
    const asked = without(outside({ applied: [toJoin("Foxes"), toJoin("Bears", { members: FULL })] }), { list: listOf([toJoin("Foxes")]) });
    expect(offers(asked.asked)).toEqual([["Foxes", "asked"], ["Bears", "asked"]]);
    expect(asked.list).toEqual({ teams: [], empty: null, waits: null });
  });

  it("who came by a link sees that team by itself and nowhere else, also once it was asked", () => {
    const list = listOf([toJoin("Foxes"), toJoin("Wolves")]);
    const came = without(outside(), { list, link: linkTo(toJoin("Foxes")) });
    expect([offers([came.link as Offer]), came.asked, offers(listed(came).teams)]).toEqual([[["Foxes", "free"]], [], [["Wolves", "free"]]]);
    const asked = without(outside({ applied: [toJoin("Foxes"), toJoin("Wolves")] }), { list, link: linkTo(toJoin("Foxes")) });
    expect([offers([asked.link as Offer]), offers(asked.asked), listed(asked).teams]).toEqual([[["Foxes", "asked"]], [["Wolves", "asked"]], []]);
    expect(without(outside(), { link: linkTo(null) }).link).toBe("gone");
  });

  it("a team says one thing: that it is asked, full, not to be asked yet, asleep, or free", () => {
    const beside = (more: Parameters<typeof toJoin>[1], applied = false) => {
      const team = toJoin("Foxes", more);
      return offers([without(outside({ applied: applied ? [team] : [] }), { link: linkTo(team) }).link as Offer])[0]![1];
    };
    const all = { members: FULL, applyFrom: inDays(5), isAwake: false };
    expect(beside(all, true)).toBe("asked");
    expect(beside(all)).toBe("full");
    expect(beside({ ...all, members: FULL - 1 })).toBe(5);
    expect(beside({ isAwake: false })).toBe("asleep");
    expect(beside({ members: FULL - 1 })).toBe("free");
  });

  it("waits by whole days, on the last of them one, and not a moment longer", () => {
    const waits = (from: number, now: number) => {
      const state = without(outside(), { list: listOf([toJoin("Foxes", { applyFrom: from })], { joinAnotherFrom: from }) }, now);
      return [listed(state).waits, offers(listed(state).teams)[0]![1]];
    };
    expect(waits(inDays(7), NOW)).toEqual([7, 7]);
    expect(waits(inDays(1, 1), inDays(0, 23))).toEqual([1, 1]);
    expect(waits(inDays(0, 16), NOW)).toEqual([1, 1]);
    expect(waits(NOW, NOW)).toEqual([null, "free"]);
  });

  it("hears how it ended with the last team, and who did not let them in", () => {
    const ended = { how: "removed", team: "Owls", at: NOW, share: 40, reason: "Away" } as const;
    const refusedBy = [{ teamId: "team-Bears", name: "Bears" }];
    expect(without(outside({ ended, refusedBy }))).toMatchObject({ role: "none", ended, refusedBy });
    expect(without(outside({ ended: { how: "closed", team: "Owls", at: NOW, share: 7 } })).ended).toEqual({ how: "closed", team: "Owls", at: NOW, share: 7 });
  });
});

describe("somebody in a team", () => {
  it("a member finds the own row and the own request, and nothing of a leader", () => {
    const state = member(asMember({ requests: [wants("Cid"), wants("Ben")], may: { save: false, request: false } }));
    expect(state.members.map(({ player, isMe }) => [player.name, isMe])).toEqual([["Ann", false], ["Ben", true], ["Cid", false]]);
    expect(state.requests.map(({ player, isMine }) => [player.name, isMine])).toEqual([["Cid", false], ["Ben", true]]);
    expect(state).toMatchObject({ role: "member", online: 2, closes: null, may: { request: false } });
    expect(["applicants", "inviteCode", "nextLeader"].filter((key) => key in state)).toEqual([]);
  });

  it("a leader has the applicants, and what they may do with each member", () => {
    const state = leader(asLeader());
    expect(state.members.map(({ player, isMe, canLead, removal }) => [player.name, isMe, canLead, removal])).toEqual([
      ["Ann", true, false, null],
      ["Ben", false, true, { share: 100 }],
      ["Cid", false, false, { share: 0 }]
    ]);
    expect(state).toMatchObject({ role: "leader", applicants: [person("Dan")], inviteCode: "K7QM2X", nextLeader: person("Ben"), may: { pay: true, disband: true } });
  });

  it("is told of another team whose link they came by, and of nothing else a link can lead to", () => {
    const cameBy = (link: AllHeard["link"], mine: MyTeam = asMember()) => (teamState(BEN, { ...NOTHING, mine: heard(mine), link }, NOW) as Member | Leader).otherTeam?.name ?? null;
    expect([cameBy(linkTo(toJoin("Foxes"))), cameBy(linkTo(toJoin("Foxes")), asLeader())]).toEqual(["Foxes", "Foxes"]);
    // Their own, one that is no more, one that is not answered yet or never, and no link at all.
    expect([linkTo(toJoin("Owls")), linkTo(null), heard<TeamBehindLink>(null), heard<TeamBehindLink>(null, true), null].map((link) => cameBy(link))).toEqual([null, null, null, null, null]);
  });

  describe("who was away how long", () => {
    const team = (...seen: readonly (number | null | "here")[]) =>
      asMember({ members: seen.map((at, n) => ({ player: person(`M${n}`), isLeader: n === 0, presence: at === "here" ? { online: true } : { online: false, seenAt: at } })) });
    const seen = (at: number | null | "here", now = NOW) => member(team(at), now).members[0]!.seen;

    it("is told by the calendar: here, today, so many days; late from the seventh, and gone from the tenth", () => {
      expect([seen("here"), seen(inDays(0, 1)), seen(null)]).toEqual([{ when: "online" }, { when: "today" }, { when: "unknown" }]);
      expect([1, 6, 7, 9, 10, 40].map((days) => seen(inDays(-days)))).toEqual([
        { when: "days", days: 1, tone: "fine" }, { when: "days", days: 6, tone: "fine" }, { when: "days", days: 7, tone: "late" },
        { when: "days", days: 9, tone: "late" }, { when: "days", days: 10, tone: "gone" }, { when: "days", days: 40, tone: "gone" }
      ]);
    });

    it("turns with the day, at midnight; a clock that is behind the server's still says today", () => {
      const lateOnTheSixth = inDays(-6, 23);
      expect([seen(lateOnTheSixth, inDays(0, 23)), seen(lateOnTheSixth, inDays(1, 0))]).toMatchObject([{ days: 6, tone: "fine" }, { days: 7, tone: "late" }]);
      expect([seen(NOW + 5_000), seen(inDays(1, 0), inDays(0, 23))]).toEqual([{ when: "today" }, { when: "today" }]);
    });

    it("puts those who are here first, then whoever was here last; of two alike, who joined first", () => {
      const names = (mine: MyTeam) => member(mine).members.map(({ player }) => player.name);
      expect(names(team(inDays(-3), null, "here", inDays(-12), inDays(0, 9), "here", inDays(0, 14), inDays(-3, 8)))).toEqual(["M2", "M5", "M4", "M6", "M0", "M7", "M3", "M1"]);
    });
  });

  describe("what can be done about a member", () => {
    const deeds = ({ members }: Member | Leader) => members.map(({ player, deeds: can }) => [player.name, can]);

    it("a member can do nothing about the others, and leave", () => {
      expect(deeds(member(asMember()))).toEqual([["Ann", []], ["Ben", ["leave"]], ["Cid", []]]);
    });

    it("a leader can do what the server lets them", () => {
      expect(deeds(leader(asLeader()))).toEqual([["Ann", ["give", "leave"]], ["Ben", ["give", "leader", "remove"]], ["Cid", ["give", "remove"]]]);
      // An empty bank has nothing for anybody.
      expect(deeds(leader(asLeader({ bank: 0 })))).toEqual([["Ann", ["leave"]], ["Ben", ["leader", "remove"]], ["Cid", ["remove"]]]);
      const [ann, ben, cid] = asLeader().members;
      const bound = asLeader({ members: [ann!, { ...ben!, removal: null }, { ...cid!, removal: null }], may: { save: false, pay: false, disband: false, takeBack: true } });
      expect(deeds(leader(bound))).toEqual([["Ann", ["leave"]], ["Ben", ["leader"]], ["Cid", []]]);
    });
  });

  it.each([
    [inDays(7), NOW, 7],
    [inDays(1, 1), inDays(0, 23), 1],
    [inDays(0, 23), NOW, 0],
    // Where the clocks go forward or back in between, one of the days has not 24 hours.
    [new Date(2027, 2, 30, 1).getTime(), new Date(2027, 2, 27, 23).getTime(), 3],
    [new Date(2027, 10, 1, 1).getTime(), new Date(2027, 9, 30, 23).getTime(), 2],
    // Payouts are switched off: the team goes on after its day.
    [inDays(-2), NOW, 0]
  ])("reads by the calendar in how many days the team closes (%#)", (at, now, days) => {
    expect(member(asMember({ closes: { at, by: person("Ann") } }), now).closes).toMatchObject({ at, by: person("Ann"), days });
  });

  it("has one way at most to stop that", () => {
    const closes = { at: inDays(6), by: person("Ann") };
    const way = (state: Member | Leader) => state.closes?.way;
    const led = (save: boolean, takeBack: boolean) => leader(asLeader({ closes, may: { save, takeBack, pay: true, disband: false } }));
    expect(way(member(asMember({ closes, may: { save: true, request: true } })))).toBe("save");
    expect(way(member(asMember({ closes, may: { save: false, request: true } })))).toBeNull();
    expect([way(led(false, true)), way(led(true, true)), way(led(true, false)), way(led(false, false))]).toEqual(["takeBack", "takeBack", "save", null]);
    expect(Object.keys(led(true, true).may).sort()).toEqual(["disband", "pay"]);
  });
});

describe("what a later release adds", () => {
  /** The same with a field nobody knows in each of its objects. */
  const withMore = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(withMore);
    if (typeof value !== "object" || value === null) return value;
    return { ...Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, withMore(inner)])), ofLater: { new: true } };
  };

  it.each<readonly [string, MyTeam]>([
    ["no team", outside({ ended: { how: "saved", team: "Owls", at: NOW }, applied: [toJoin("Bears")], refusedBy: [{ teamId: "x", name: "Wolves" }] })],
    ["a member", asMember({ requests: [wants("Ben")], closes: { at: inDays(6), by: null } })],
    ["a leader", asLeader({ requests: [wants("Cid")], depositNeeds: { days: { done: 1, needed: 5 }, games: { done: 2, needed: 20 } } })]
  ])("changes nothing of the state of %s", (_who, mine) => {
    const state = (more: (value: unknown) => unknown) =>
      teamState(BEN, {
        mine: heard<MyTeam>(myTeamSchema.parse(more(mine))),
        list: heard<TeamList>(teamListSchema.parse(more({ teams: [toJoin("Foxes")], isAnyTeam: true, joinAnotherFrom: null }))),
        link: heard<TeamBehindLink>(teamBehindLinkSchema.parse(more({ team: toJoin("Wolves") })))
      }, NOW);
    expect(state(withMore)).toEqual(state((value) => value));
    expect(state(withMore).role).toBe(mine.role);
  });
});

describe("what makes the last answer old", () => {
  const line = (more: object): social.ServerMessage => ({ type: "SOCIAL_TEAM_LINE", notice: false, line: { seq: 1, at: NOW, ...more } }) as social.ServerMessage;
  const seen = (name: string, online: boolean): social.ServerMessage => ({
    type: "SOCIAL_PRESENCE",
    changes: [{ u: keyOf("Eve"), friend: true, online: true, place: null }, { u: keyOf(name), friend: false, ...(online ? { online, place: null } : { online, seenAt: NOW }) }]
  });

  it.each<readonly [string, social.ServerMessage]>([
    ["the line has opened: what was told before is missed", { type: "SOCIAL_STATE", now: NOW, online: [], unread: { letters: 0, requests: 0, team: 0, teamRequests: 0, friends: 0 } }],
    ["the team has changed", { type: "SOCIAL_TEAM_CHANGED", what: "unknown", applicant: null }],
    ["a request was answered", { type: "SOCIAL_TEAM_REQUEST", requestId: "r", notice: false, state: "cancelled" }],
    ["a request is made", line({ kind: "request", player: { u: null, name: "Cid" }, requestId: "r", amount: 1, reason: "The cup" })],
    ["a line of a later release", line({ kind: "unknown" })],
    ["a member comes", seen("Cid", true)],
    ["a member goes", seen("Ben", false)]
  ])("%s", (_what, message) => {
    expect(isTeamNews(message, asMember())).toBe(true);
  });

  it.each<readonly [string, social.ServerMessage]>([
    ["what somebody has written", line({ kind: "text", author: null, text: "Hello" })],
    ["a member who is here sits down somewhere", seen("Ben", true)],
    ["somebody else comes", seen("Zoe", true)],
    ["a parcel", { type: "SOCIAL_PARCEL" }]
  ])("not: %s", (_what, message) => {
    expect(isTeamNews(message, asMember())).toBe(false);
  });

  it("a member who has not played today and is at no table any more: they may have finished a game there", () => {
    const mine = asMember();
    const played = (playedToday: boolean) => ({ ...mine, members: mine.members.map((mate) => ({ ...mate, playedToday })) });
    const sits = (place: social.Place | null): social.ServerMessage => ({ type: "SOCIAL_PRESENCE", changes: [{ u: keyOf("Ben"), friend: false, online: true, place }] });
    expect([isTeamNews(sits(null), played(false)), isTeamNews(sits(null), played(true))]).toEqual([true, false]);
    for (const place of [{ kind: "poker", state: "playing" }, { kind: "cup" }, { kind: "private" }] as const) expect(isTeamNews(sits(place), played(false)), place.kind).toBe(false);
  });

  it("who comes and goes is no news without a team", () => {
    expect([isTeamNews(seen("Cid", true), outside()), isTeamNews(seen("Cid", true), null)]).toEqual([false, false]);
  });
});
