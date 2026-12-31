import { social, type PublicKey } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { afterMessage, type SocialState } from "../../lib/social/socialState";
import { withLine } from "../../lib/social/withLine";

const ann: social.Person = { u: "0123456789abcdef0123456789abcdef" as PublicKey, name: "Ann", avatar: "avatar-03" };
const line = (seq: number): social.TeamLine => ({ seq, at: seq, kind: "text", author: ann, text: `word ${seq}` });

describe("the numbers beside the signs", () => {
  const first: social.ServerMessage = { type: "SOCIAL_STATE", now: 1, online: [], unread: { letters: 1, requests: 2, team: 3, teamRequests: 4, friends: 5 } };
  const numbersAfter = (...messages: readonly social.ServerMessage[]): SocialState["unread"] | undefined =>
    messages.reduce<SocialState | null>(afterMessage, null)?.unread;

  it("those of the team are what its last message says, whatever that tells of", () => {
    const unread = { team: 7, teamRequests: 1 };
    const expected = { letters: 1, requests: 2, friends: 5, ...unread };
    expect(numbersAfter(first, { type: "SOCIAL_TEAM_LINE", line: line(8), notice: true, unread })).toEqual(expected);
    expect(numbersAfter(first, { type: "SOCIAL_TEAM_REQUEST", requestId: "r1", state: "cancelled", notice: false, unread })).toEqual(expected);
    expect(numbersAfter(first, { type: "SOCIAL_TEAM_CHANGED", what: "applications", applicant: ann, unread })).toEqual(expected);
    expect(numbersAfter(first, { type: "SOCIAL_TEAM_READ", seq: 8, unread }, { type: "SOCIAL_FRIEND", kind: "asked", player: ann, waiting: 6 })).toEqual({ ...expected, friends: 6 });
  });

  it("those of letters are what the last letter or the last news of a talk says", () => {
    const thread: social.ThreadRow = { id: "t", with: ann, state: "open", last: { at: 1, mine: false, text: "Hello" }, unread: 9, readSeq: 0 };
    const letter: social.ServerMessage = { type: "SOCIAL_LETTER", letter: { seq: 1, at: 1, mine: false, text: "Hello" }, thread, notice: true, unread: { letters: 9, requests: 2 } };
    expect(numbersAfter(first, letter)).toEqual({ ...first.unread, letters: 9 });
    expect(numbersAfter(first, letter, { type: "SOCIAL_THREAD", thread, unread: { letters: 0, requests: 1 } })).toEqual({ ...first.unread, letters: 0, requests: 1 });
  });

  it("stay as they were when a server does not say them, and are not known before its first word", () => {
    expect(numbersAfter(first, { type: "SOCIAL_TEAM_READ", seq: 8 })).toEqual(first.unread);
    expect(numbersAfter({ type: "SOCIAL_TEAM_READ", seq: 8, unread: { team: 0, teamRequests: 0 } })).toBeUndefined();
  });
});

describe("a line that comes to a chat that is open", () => {
  const lines = [line(4), line(5)];

  it("stands at its end", () => {
    expect(withLine(lines, line(6))).toEqual([line(4), line(5), line(6)]);
  });

  it("is there once, also if the page has asked for the chat meanwhile", () => {
    expect(withLine(lines, line(5))).toEqual(lines);
    expect(withLine(lines, line(3))).toEqual(lines);
  });

  it("before which one is missing is not put in: the chat has to be asked for again", () => {
    expect(withLine(lines, line(7))).toBeNull();
    expect(withLine([], line(7))).toBeNull();
  });
});
