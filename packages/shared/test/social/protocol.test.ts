import { describe, expect, it } from "vitest";

import { parsePublicKey } from "../../src/avatarCatalog.js";
import { social } from "../../src/index.js";

/**
 * What a page makes of the social line. Pages and servers of different releases meet on it: what the
 * page knows it reads whole, and what it does not know it leaves out and goes on.
 */

const ANN = parsePublicKey("0123456789abcdef0123456789abcdef")!;
const BOB = parsePublicKey("f".repeat(32))!;
/** As an account's id looks. */
const ACCOUNT_ID = "4c1f7a52-0b1e-4b7e-9a53-1d3a6f0c2b11";

const ann: social.Person = { u: ANN, name: "Ann", avatar: "avatar-03" };
const bob = { u: BOB, name: "Bob" };
/** Somebody whose account is gone: the line keeps the name. */
const former = { u: null, name: "Kim" };

const joinable = { roomId: "room-1", fee: 500 };
/** What waits in the reader's team, as a server says it that counts. */
const unread: social.TeamUnread = { team: 3, teamRequests: 1 };
const nobodyNew = { letters: 0, requests: 0, team: 0, teamRequests: 0, friends: 0 };

const LINES: readonly social.TeamLine[] = [
  { seq: 1, at: 10, kind: "created", player: bob },
  { seq: 2, at: 11, kind: "joined", player: former },
  { seq: 3, at: 12, kind: "text", author: ann, text: "Who plays tonight?" },
  { seq: 4, at: 13, kind: "text", author: null, text: "From an account that is gone" },
  { seq: 5, at: 14, kind: "left", player: former },
  { seq: 6, at: 15, kind: "removed", player: former },
  { seq: 7, at: 16, kind: "leader", player: bob, by: former },
  { seq: 8, at: 17, kind: "leader", player: bob, by: null },
  { seq: 9, at: 18, kind: "request", player: bob, requestId: "r1", amount: 1_000_000, reason: "Room, 20:00" },
  { seq: 10, at: 19, kind: "granted", player: bob, by: former, amount: 3_000_000_000 },
  { seq: 11, at: 20, kind: "granted", player: bob, by: null, amount: 1 },
  { seq: 12, at: 21, kind: "declined", player: bob, requestId: "r1", amount: 1_000_000 },
  { seq: 13, at: 22, kind: "deposit", player: bob, amount: 5 },
  { seq: 14, at: 23, kind: "invested", player: bob, amount: 5 },
  { seq: 15, at: 24, kind: "level", level: 1 },
  { seq: 16, at: 25, kind: "disband", player: bob, closesAt: 99 },
  { seq: 17, at: 26, kind: "kept", player: bob, saved: true },
  { seq: 18, at: 27, kind: "kept", player: bob, saved: false },
  { seq: 19, at: 28, kind: "renamed" },
  { seq: 20, at: 29, kind: "gaveEach", by: bob, amount: 1_000_000 },
  { seq: 21, at: 30, kind: "gaveEach", by: former, amount: 1 }
];

const thread: social.ThreadRow = {
  id: "t1",
  with: ann,
  state: "open",
  last: { mine: false, text: "I am keeping a seat for you", at: 5 },
  unread: 2,
  readSeq: 4
};
const letter: social.Letter = { seq: 6, at: 5, mine: false, text: "I am keeping a seat for you" };

const MESSAGES: readonly social.ServerMessage[] = [
  {
    type: "SOCIAL_STATE",
    now: 1,
    online: [
      { u: ANN, friend: true, online: true, place: { kind: "poker", state: "waiting", taken: 2, seats: 4, join: joinable } },
      { u: BOB, friend: false, online: true, place: null }
    ],
    unread: { letters: 1, requests: 2, team: 3, teamRequests: 4, friends: 5 }
  },
  {
    type: "SOCIAL_PRESENCE",
    changes: [
      { u: ANN, friend: true, online: true, place: { kind: "classic", state: "waiting", taken: 4, seats: 4, join: null } },
      { u: ANN, friend: true, online: true, place: { kind: "fives", state: "waiting", taken: 1, seats: 4, join: joinable } },
      { u: ANN, friend: true, online: true, place: { kind: "fives", state: "playing" } },
      { u: ANN, friend: true, online: true, place: { kind: "private" } },
      { u: ANN, friend: true, online: true, place: { kind: "cup" } },
      { u: ANN, friend: true, online: true, place: { kind: "league" } },
      { u: ANN, friend: true, online: false, seenAt: null },
      { u: BOB, friend: false, online: false, seenAt: 7 }
    ]
  },
  ...(["asked", "waits", "accepted", "gone"] as const).map((kind) => ({ type: "SOCIAL_FRIEND" as const, kind, player: ann, waiting: 3 })),
  { type: "SOCIAL_CALL", player: ann, code: "ABCD2345", over: false },
  { type: "SOCIAL_CALL", player: ann, code: "ABCD2345", over: true },
  { type: "SOCIAL_PARCEL" },
  { type: "SOCIAL_COINS", balance: 1_005_000 },
  { type: "SOCIAL_COINS", balance: 0 },
  { type: "SOCIAL_COINS", balance: 220_000, by: "cup" },
  ...LINES.map((line) => ({ type: "SOCIAL_TEAM_LINE" as const, line, notice: true, unread })),
  { type: "SOCIAL_TEAM_REQUEST", requestId: "r1", state: "approved", granted: 900_000, notice: false, unread },
  { type: "SOCIAL_TEAM_REQUEST", requestId: "r1", state: "declined", answer: "Next week", notice: false },
  { type: "SOCIAL_TEAM_REQUEST", requestId: "r1", state: "declined", answer: null, notice: false },
  { type: "SOCIAL_TEAM_REQUEST", requestId: "r1", state: "cancelled", notice: false },
  { type: "SOCIAL_TEAM_REQUEST", requestId: "r1", state: "expired", notice: true },
  ...(["members", "bank", "crystal", "self"] as const).map((what) => ({ type: "SOCIAL_TEAM_CHANGED" as const, what, applicant: null })),
  { type: "SOCIAL_TEAM_CHANGED", what: "applications", applicant: ann, unread },
  { type: "SOCIAL_TEAM_READ", seq: 0, unread },
  { type: "SOCIAL_LETTER", letter, thread, notice: true },
  ...(["open", "asks", "waits", "gone"] as const).map((state) => ({ type: "SOCIAL_THREAD" as const, thread: { ...thread, state } })),
  { type: "SOCIAL_SWITCHES", off: ["social", "teams"] }
];

/** As it comes off the socket. */
const read = (message: unknown): social.ServerMessage | null => social.readServerMessage(JSON.parse(JSON.stringify(message)));
const readLine = (line: unknown): unknown => read({ type: "SOCIAL_TEAM_LINE", line, notice: true });
const readPlace = (place: unknown): unknown => {
  const message = read({ type: "SOCIAL_PRESENCE", changes: [{ u: ANN, friend: true, online: true, place }] });
  return message?.type === "SOCIAL_PRESENCE" && message.changes[0]?.online === true ? message.changes[0].place : "not read";
};

describe("what the page knows", () => {
  it.each(MESSAGES.map((message) => [JSON.stringify(message).slice(0, 110), message] as const))("%s", (_, message) => {
    expect(read(message)).toEqual(message);
    expect(message.type.startsWith(social.SOCIAL_MESSAGE_PREFIX)).toBe(true);
  });

  it("all thirteen messages and all sixteen kinds of line stand above", () => {
    expect(new Set(MESSAGES.map(({ type }) => type)).size).toBe(13);
    expect(new Set(LINES.map(({ kind }) => kind)).size).toBe(16);
  });
});

describe("a server that is newer than the page", () => {
  it.each([{ type: "SOCIAL_LEAGUE", points: 5 }, { type: "WELCOME" }, { points: 5 }, "SOCIAL_PARCEL", null, [], 7])("%j is skipped", (message) => {
    expect(read(message)).toBeNull();
  });

  /** Every object in it with one field more than the page knows. */
  const withMore = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(withMore);
    if (typeof value !== "object" || value === null) return value;
    return { ...Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, withMore(inner)])), userId: ACCOUNT_ID };
  };

  it("fields the page does not know are left out, wherever they stand", () => {
    expect(MESSAGES.map((message) => read(withMore(message)))).toEqual(MESSAGES);
  });

  it("a line of a kind the page does not know keeps its number", () => {
    const line = { seq: 20, at: 30, kind: "anniversary", years: 2 };
    expect(readLine(line)).toEqual({ type: "SOCIAL_TEAM_LINE", line: { seq: 20, at: 30, kind: "unknown" }, notice: true });
  });

  it("so does a line of a known kind that no longer says what it said", () => {
    expect(readLine({ seq: 20, at: 30, kind: "deposit", sum: 5 })).toMatchObject({ line: { seq: 20, kind: "unknown" } });
  });

  it("so does a gift to each member that does not say who gave it: only the leader gives", () => {
    expect(readLine({ seq: 20, at: 29, kind: "gaveEach", by: null, amount: 5 })).toMatchObject({ line: { seq: 20, kind: "unknown" } });
  });

  it.each([0, -1, 1.5, "3", null, undefined])("a line with the number %s is not read, whatever its kind", (seq) => {
    expect(readLine({ ...LINES[2], seq })).toBeNull();
    expect(readLine({ seq, at: 30, kind: "anniversary" })).toBeNull();
  });

  it.each([-1, 1.5, "3", null, undefined])("a chat read up to %s is not read", (seq) => {
    expect(read({ type: "SOCIAL_TEAM_READ", seq })).toBeNull();
  });

  it.each([{ kind: "arena" }, { kind: "chess", state: "waiting", taken: 1, seats: 2, join: null }, { kind: "poker", state: "dealing" }, { kind: "poker" }, "poker", undefined])("at a place such as %j a friend is just online", (place) => {
    expect(readPlace(place)).toBeNull();
  });

  it("a table that is joined in a way the page does not know has no Join", () => {
    const table = { kind: "poker", state: "waiting", taken: 1, seats: 4 };
    expect(readPlace({ ...table, join: { ticket: "x" } })).toEqual({ ...table, join: null });
    expect(readPlace(table)).toEqual({ ...table, join: null });
  });

  it("coins of somebody the page does not know are in the purse all the same, and are not the team's", () => {
    expect(read({ type: "SOCIAL_COINS", balance: 5, by: "uncle" })).toEqual({ type: "SOCIAL_COINS", balance: 5, by: "unknown" });
  });

  it("a team that changed in a way the page does not know has changed all the same", () => {
    const changed = { type: "SOCIAL_TEAM_CHANGED", what: "unknown", applicant: null };
    expect(read({ type: "SOCIAL_TEAM_CHANGED", what: "emblem" })).toEqual(changed);
    expect(read({ type: "SOCIAL_TEAM_CHANGED", what: "members", applicant: { name: "Ann" } })).toEqual({ ...changed, what: "members" });
  });

  it.each([
    { type: "SOCIAL_FRIEND", kind: "married", player: ann, waiting: 1 },
    { type: "SOCIAL_CALL", player: ann },
    { type: "SOCIAL_COINS" },
    { type: "SOCIAL_COINS", balance: 1.5 },
    { type: "SOCIAL_TEAM_REQUEST", requestId: "r1", state: "halved" },
    { type: "SOCIAL_THREAD", thread: { ...thread, state: "frozen" } }
  ])("%j says nothing the page could show", (message) => {
    expect(read(message)).toBeNull();
  });

  it("one person or switch the page cannot read does not hide the others", () => {
    const here = { u: ANN, friend: true, online: true, place: null };
    expect(read({ type: "SOCIAL_PRESENCE", changes: [{ ...here, u: "x" }, { ...here, friend: undefined }, here, null] })).toEqual({ type: "SOCIAL_PRESENCE", changes: [here] });
    expect(read({ type: "SOCIAL_STATE", now: 1, online: [{ u: ANN }, here], unread: nobodyNew })).toMatchObject({ online: [here] });
    expect(read({ type: "SOCIAL_SWITCHES", off: [1, "teams"] })).toEqual({ type: "SOCIAL_SWITCHES", off: ["teams"] });
    expect(read({ type: "SOCIAL_SWITCHES", off: "teams" })).toBeNull();
  });
});

describe("a server that is older than the page", () => {
  it("numbers it does not have yet are 0", () => {
    const state = { type: "SOCIAL_STATE", now: 1, online: [] };
    expect(read({ ...state, unread: { friends: 2 } })).toEqual({ ...state, unread: { ...nobodyNew, friends: 2 } });
    expect(read({ ...state, unread: { friends: -1, team: "many" } })).toEqual({ ...state, unread: nobodyNew });
    expect(read(state)).toEqual({ ...state, unread: nobodyNew });
    const asked = { type: "SOCIAL_FRIEND", kind: "asked", player: ann };
    expect(read(asked)).toEqual({ ...asked, waiting: 0 });
  });

  it("a message of the team without the numbers, or with some it cannot read, tells the rest", () => {
    const seen = { type: "SOCIAL_TEAM_READ", seq: 4 };
    expect(read(seen)).toEqual(seen);
    expect(read({ ...seen, unread: 3 })).toEqual(seen);
    expect(read({ ...seen, unread: { team: 3, teamRequests: -1 } })).toEqual({ ...seen, unread: { team: 3, teamRequests: 0 } });
  });

  it("what does not say that it is a notice is none", () => {
    expect(read({ type: "SOCIAL_TEAM_LINE", line: LINES[0] })).toMatchObject({ notice: false });
    expect(read({ type: "SOCIAL_LETTER", letter, thread })).toMatchObject({ notice: false });
    expect(read({ type: "SOCIAL_TEAM_REQUEST", requestId: "r1", state: "cancelled" })).toMatchObject({ notice: false });
  });

  it("a mate whose last visit it does not tell is just away", () => {
    const away = { u: BOB, friend: false, online: false };
    expect(read({ type: "SOCIAL_PRESENCE", changes: [away] })).toEqual({ type: "SOCIAL_PRESENCE", changes: [{ ...away, seenAt: null }] });
  });
});

describe("the numbers of what waits", () => {
  const before: social.Unread = { letters: 1, requests: 2, team: 7, teamRequests: 7, friends: 7 };
  const after = (message: social.ServerMessage): social.Unread => social.unreadAfter(before, message);
  const about = (type: string): readonly social.ServerMessage[] => MESSAGES.filter((message) => message.type === type);

  it("are all told with the first message, and those of friends with every news of a friend", () => {
    expect(after(about("SOCIAL_STATE")[0]!)).toEqual({ letters: 1, requests: 2, team: 3, teamRequests: 4, friends: 5 });
    for (const news of about("SOCIAL_FRIEND")) expect(after(news)).toEqual({ ...before, friends: 3 });
  });

  it("those of the team come with each of its messages, and stay where an older server does not say them", () => {
    for (const type of ["SOCIAL_TEAM_LINE", "SOCIAL_TEAM_REQUEST", "SOCIAL_TEAM_CHANGED", "SOCIAL_TEAM_READ"]) {
      expect(about(type).length).toBeGreaterThan(0);
      for (const news of about(type)) {
        expect(after({ ...news, unread } as social.ServerMessage), type).toEqual({ ...before, ...unread });
        expect(after({ ...news, unread: undefined } as social.ServerMessage), type).toEqual(before);
      }
    }
  });

  it("those of letters come with each letter and with every news of a talk, and stay where a server does not say them", () => {
    const waits = { letters: 4, requests: 0 };
    for (const type of ["SOCIAL_LETTER", "SOCIAL_THREAD"]) {
      expect(about(type).length).toBeGreaterThan(0);
      for (const news of about(type)) {
        expect(after(read({ ...news, unread: waits })!), type).toEqual({ ...before, ...waits });
        for (const unsaid of [undefined, 4]) expect(after(read({ ...news, unread: unsaid })!), type).toEqual(before);
      }
    }
  });

  it("nothing else changes them", () => {
    for (const type of ["SOCIAL_PRESENCE", "SOCIAL_CALL", "SOCIAL_PARCEL", "SOCIAL_COINS", "SOCIAL_SWITCHES"]) expect(after(about(type)[0]!), type).toEqual(before);
  });
});

it("nobody is named by the id of an account", () => {
  const named = { ...ann, u: ACCOUNT_ID };
  expect(read({ type: "SOCIAL_FRIEND", kind: "asked", player: named, waiting: 1 })).toBeNull();
  expect(read({ type: "SOCIAL_CALL", player: named, code: "ABCD2345" })).toBeNull();
  expect(read({ type: "SOCIAL_THREAD", thread: { ...thread, with: named } })).toBeNull();
  expect(readLine({ ...LINES[2], author: named })).toMatchObject({ line: { kind: "unknown" } });
  expect(readLine({ ...LINES[0], player: named })).toMatchObject({ line: { kind: "unknown" } });
});
