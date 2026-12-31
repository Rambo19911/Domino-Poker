import type { MayWrite } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { mayWrite } from "../../src/letters/mayWrite.js";
import type { Between } from "../../src/storage/LetterStore.js";

/** Two who have nothing to do with each other. */
const STRANGERS: Between = { blocked: false, lettersFrom: "all", friends: false, sameTeam: false, metToday: false, talk: null };

const talk = (state: "request" | "open" | "declined", by: "me" | "them") => ({ talk: { id: "talk", state, startedByMe: by === "me" } });
const friends = { friends: true };
const mates = { sameTeam: true };
const met = { metToday: true };
/** All that could let a letter through. */
const everything = { ...friends, ...mates, ...met, ...talk("open", "me") };

describe("whether a player may write to another", () => {
  it.each<[string, Partial<Between>, MayWrite]>([
    ["never past a block, whatever else they are to each other", { ...everything, blocked: true }, "closed"],
    ["never to who takes letters from nobody", { ...everything, lettersFrom: "none" }, "closed"],
    ["a friend", friends, "open"],
    ["a friend, to who takes letters from friends alone", { ...friends, lettersFrom: "friends" }, "open"],
    ["a friend whose first letter was refused before they were friends", { ...friends, ...talk("declined", "me") }, "open"],
    ["nobody else to who takes letters from friends alone", { ...everything, friends: false, lettersFrom: "friends" }, "closed"],
    ["somebody of the same team", mates, "open"],
    ["somebody of the same team whose first letter waited", { ...mates, ...talk("request", "me") }, "open"],
    ["on in a talk that is open, long after the table", talk("open", "me"), "open"],
    ["on in a talk that is open, whoever began it", talk("open", "them"), "open"],
    ["no second letter to a stranger before the yes", { ...met, ...talk("request", "me") }, "waits"],
    ["no second letter to a stranger after a no, and it looks the same", { ...met, ...talk("declined", "me") }, "waits"],
    ["an answer to a stranger's first letter, long after the table", talk("request", "them"), "open"],
    ["to a stranger they had refused", talk("declined", "them"), "open"],
    ["a first letter to who sat at a table with them in the last 24 hours", met, "request"],
    ["not to anybody else", {}, "not_allowed"]
  ])("%s", (_who, between, may) => {
    expect(mayWrite({ ...STRANGERS, ...between })).toBe(may);
  });
});
