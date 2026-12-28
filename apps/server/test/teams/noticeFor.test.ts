import { social } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { noticeFor } from "../../src/teams/noticeFor.js";
import { publicKeyOf } from "../cup/keys.js";

/** Ann leads; Bob is whom a line tells of, or who wrote it; Cat only reads. */
type Reader = "ann" | "bob" | "cat";
const READERS: readonly Reader[] = ["ann", "bob", "cat"];

const named = (name: Reader) => ({ u: publicKeyOf(name), name });
const at = { seq: 5, at: 10 };
const about = (player: Reader) => ({ ...at, player: named(player) });
const wish = { requestId: "r1", amount: 5 };

/** Who is shown a notice of `line`. `authorId`: whom it tells of; `byId`: who did that. */
const shown = (line: social.TeamLine, authorId: Reader | null, byId: Reader | null = null): readonly Reader[] =>
  READERS.filter((userId) => noticeFor({ line, authorId, byId }, { userId, isLeader: userId === "ann" }));

const ALL = READERS;

describe("who is shown a notice of what", () => {
  const written = (author: Reader): social.TeamLine => ({ ...at, kind: "text", author: { ...named(author), avatar: "avatar-01" }, text: "Hello" });

  it.each<readonly [string, readonly Reader[], readonly Reader[]]>([
    ["what somebody wrote: all but who wrote it", shown(written("bob"), "bob"), ["ann", "cat"]],
    ["what the leader wrote: all but the leader", shown(written("ann"), "ann"), ["bob", "cat"]],
    ["words of an account that is gone: all", shown({ ...at, kind: "text", author: null, text: "Hello" }, null), ALL],
    ["coins put into the crystal: all", shown({ ...about("bob"), kind: "invested", amount: 5 }, "bob"), ALL],
    ["a new level: all", shown({ ...at, kind: "level", level: 2 }, null), ALL],
    ["somebody joined: all, also who was let in", shown({ ...about("bob"), kind: "joined" }, "bob", "ann"), ALL],
    ["somebody left: all", shown({ ...about("bob"), kind: "left" }, "bob"), ALL],
    ["somebody was removed: all, also they", shown({ ...about("bob"), kind: "removed" }, "bob", "ann"), ALL],
    ["a new leader: all", shown({ ...about("bob"), kind: "leader", by: named("ann") }, "bob", "ann"), ALL],
    ["a new leader the game chose: all", shown({ ...about("bob"), kind: "leader", by: null }, "bob"), ALL],
    ["a request: the leader", shown({ ...about("bob"), ...wish, kind: "request", reason: "The cup" }, "bob"), ["ann"]],
    ["a request of the leader: nobody", shown({ ...about("ann"), ...wish, kind: "request", reason: "The cup" }, "ann"), []],
    ["a request that was granted: who asked", shown({ ...about("bob"), kind: "granted", by: named("ann"), amount: 5 }, "bob", "ann"), ["bob"]],
    ["coins the leader took: nobody", shown({ ...about("ann"), kind: "granted", by: null, amount: 5 }, "ann"), []],
    ["a request that was declined: who asked", shown({ ...about("bob"), ...wish, kind: "declined" }, "bob", "ann"), ["bob"]],
    ["the leader's request the leader declined: nobody", shown({ ...about("ann"), ...wish, kind: "declined" }, "ann", "ann"), []],
    ["coins for each: all but the leader who gave them", shown({ ...at, kind: "gaveEach", by: named("ann"), amount: 5 }, null, "ann"), ["bob", "cat"]],
    ["the team is disbanded: all but who did it", shown({ ...about("ann"), kind: "disband", closesAt: 99 }, "ann"), ["bob", "cat"]],
    ["the team goes on after all: all but who saw to it", shown({ ...about("bob"), kind: "kept", saved: true }, "bob"), ["ann", "cat"]],
    ["the team was founded: nobody", shown({ ...about("ann"), kind: "created" }, "ann"), []],
    ["coins put into the bank: nobody", shown({ ...about("bob"), kind: "deposit", amount: 5 }, "bob"), []],
    ["another name for the team: nobody", shown({ ...at, kind: "renamed" }, null), []],
    ["something this server does not know: nobody", shown({ ...at, kind: "unknown" }, null), []]
  ])("%s", (_, who, expected) => {
    expect(who).toEqual(expected);
  });
});
