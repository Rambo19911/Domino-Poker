import { describe, expect, it } from "vitest";

import { LIVE_CLIENT_TYPES, liveClientMessageSchema, MAX_STAGE_TOPICS } from "../../src/cup/live.js";

const reads = (message: unknown): boolean => liveClientMessageSchema.safeParse(message).success;

describe("what a connection may send about the cup's live data", () => {
  it("subscribes to the four topics, a stage by its index", () => {
    expect(reads({ type: "CUP_SUBSCRIBE", topics: ["summary", "race", "me", "stage:0", "stage:12"], have: { summary: 5 } })).toBe(true);
    expect(reads({ type: "CUP_SUBSCRIBE", topics: [] })).toBe(true);
  });

  it("names no topic there is not, and no stage past the last there may be", () => {
    expect(reads({ type: "CUP_SUBSCRIBE", topics: ["stage:"] })).toBe(false);
    expect(reads({ type: "CUP_SUBSCRIBE", topics: ["stage:01"] })).toBe(false);
    expect(reads({ type: "CUP_SUBSCRIBE", topics: [`stage:${MAX_STAGE_TOPICS}`] })).toBe(false);
    expect(reads({ type: "CUP_SUBSCRIBE", topics: [`stage:${MAX_STAGE_TOPICS - 1}`] })).toBe(true);
    expect(reads({ type: "CUP_SUBSCRIBE", topics: ["hands"] })).toBe(false);
    expect(reads({ type: "CUP_SUBSCRIBE", topics: ["summary"], have: { summary: -1 } })).toBe(false);
    expect(reads({ type: "CUP_SUBSCRIBE", topics: ["summary"], extra: 1 })).toBe(false);
    const every = ["summary", "race", "me", ...Array.from({ length: MAX_STAGE_TOPICS }, (_unused, index) => `stage:${index}`)];
    expect(reads({ type: "CUP_SUBSCRIBE", topics: every })).toBe(true);
    expect(reads({ type: "CUP_SUBSCRIBE", topics: [...every, "summary"] })).toBe(false);
    expect(reads({ type: "CUP_SUBSCRIBE", topics: [], have: { ["x".repeat(17)]: 1 } })).toBe(false);
  });

  it("asks for a page of players or the champions with an id the answer repeats", () => {
    expect(reads({ type: "CUP_PLAYERS", requestId: "r1", q: "ann", filter: "in", cursor: "u7" })).toBe(true);
    expect(reads({ type: "CUP_PLAYERS", requestId: "r1" })).toBe(true);
    expect(reads({ type: "CUP_PLAYERS", requestId: "r1", q: "x".repeat(33) })).toBe(false);
    expect(reads({ type: "CUP_PLAYERS", requestId: "r1", filter: "bots" })).toBe(false);
    expect(reads({ type: "CUP_PLAYERS", q: "ann" })).toBe(false);
    expect(reads({ type: "CUP_CHAMPIONS", requestId: "r2" })).toBe(true);
  });

  it("lists every type it reads", () => {
    expect([...LIVE_CLIENT_TYPES].sort()).toEqual(liveClientMessageSchema.options.map((option) => option.shape.type.value).sort());
  });
});
