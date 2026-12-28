import { describe, expect, it } from "vitest";

import { readTeamChatSchema, sayInTeamSchema, teamChatSchema } from "../../src/index.js";

const teamId = "4c1f7a52-0b1e-4b7e-9a53-1d3a6f0c2b11";
const pressId = "9d1f7a52-0b1e-4b7e-9a53-1d3a6f0c2b22";

describe("what a player says to the team", () => {
  /** The text as it goes on; `null`: refused. */
  const said = (text: unknown): string | null => sayInTeamSchema.safeParse({ teamId, pressId, text }).data?.text ?? null;

  it("is told without the spaces round it, up to 200 characters as a player counts them", () => {
    expect(said("  Who plays tonight?\n")).toBe("Who plays tonight?");
    expect(said("a".repeat(200))).toHaveLength(200);
    expect(said("a".repeat(201))).toBeNull();
    // One character on the screen, two in the computer.
    expect(said("🁣".repeat(200))).toBe("🁣".repeat(200));
    expect(said("🁣".repeat(201))).toBeNull();
    expect(said(` ${"a".repeat(200)} `)).toHaveLength(200);
  });

  it.each(["", "  \n ", "a\0b", 7, null, undefined])("%j is nothing to tell", (text) => {
    expect(said(text)).toBeNull();
  });

  it("belongs to one team and to one press", () => {
    expect(sayInTeamSchema.safeParse({ teamId, text: "Hello" }).success).toBe(false);
    expect(sayInTeamSchema.safeParse({ pressId, text: "Hello" }).success).toBe(false);
    expect(sayInTeamSchema.safeParse({ teamId, pressId, text: "Hello", author: "Ann" }).success).toBe(false);
  });
});

it("a chat is read up to a line, by a number every database can keep", () => {
  const isRead = (seq: unknown): boolean => readTeamChatSchema.safeParse({ teamId, seq }).success;
  expect([1, 2_147_483_647].map(isRead)).toEqual([true, true]);
  expect([0, -1, 1.5, 2_147_483_648, "3", null, undefined].map(isRead)).toEqual(Array(7).fill(false));
});

it("a line or a request of a later release does not hide the others", () => {
  const text = { seq: 2, at: 5, kind: "text", author: null, text: "Hello" };
  const request = { requestId: "r1", state: "open", granted: null, answer: null };
  expect(teamChatSchema.parse({ teamId, lines: [{ seq: 1, at: 4, kind: "anniversary" }, text, { at: 6 }], requests: [{ ...request, state: "halved" }, request], readSeq: 1 })).toEqual({
    teamId,
    lines: [{ seq: 1, at: 4, kind: "unknown" }, text],
    requests: [request],
    readSeq: 1
  });
});
