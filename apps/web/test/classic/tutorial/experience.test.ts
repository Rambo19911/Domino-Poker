import { describe, expect, it } from "vitest";

import { experienceOf, playedBefore, tutorialPlayerOf, type TutorialPlayer } from "../../../lib/classic/tutorial/experience";

const stats = (games: number) => ({ games, wins: 0, winRate: 0, points: 0, roundsWon: 0, places: [0, 0, 0, 0] as [number, number, number, number], rated: { games: 0, wins: 0 } });
const anna: TutorialPlayer = { kind: "account", id: "u-anna", token: "token-anna" };

describe("an account's Classic games", () => {
  it("has played before with one game in its statistics, a game left early too", () => {
    expect(playedBefore({ kind: "ready", data: stats(1) })).toBe(true);
    expect(playedBefore({ kind: "ready", data: stats(14) })).toBe(true);
  });

  it("has not with none", () => {
    expect(playedBefore({ kind: "ready", data: stats(0) })).toBe(false);
  });

  it("is taken as new when the statistics did not come: the browser's own note then decides", () => {
    expect(playedBefore({ kind: "failed" })).toBe(false);
  });
});

describe("what is known of the player", () => {
  it("asks nothing of a guest", () => {
    expect(experienceOf({ kind: "guest" }, null, false)).toBe("new");
  });

  it("is being asked for an account until its answer comes", () => {
    expect(experienceOf(anna, null, false)).toBe("asking");
    expect(experienceOf(anna, { of: "u-anna", played: false }, false)).toBe("new");
    expect(experienceOf(anna, { of: "u-anna", played: true }, false)).toBe("played");
  });

  it("does not take another account's answer for this one's", () => {
    expect(experienceOf(anna, { of: "u-ben", played: true }, false)).toBe("asking");
  });

  it("is being asked while the app does not know yet who plays", () => {
    expect(experienceOf({ kind: "unknown" }, null, false)).toBe("asking");
  });

  it("goes on as new once the wait is over, and still hears a late answer", () => {
    expect(experienceOf(anna, null, true)).toBe("new");
    expect(experienceOf({ kind: "unknown" }, null, true)).toBe("new");
    expect(experienceOf(anna, { of: "u-anna", played: true }, true)).toBe("played");
  });
});

describe("who is at the table, as the app's sign-in has them", () => {
  it("is not known while the app is still signing the player in", () => {
    expect(tutorialPlayerOf({ status: "loading", user: null, token: "token-anna" })).toEqual({ kind: "unknown" });
  });

  it("is the account once it is signed in", () => {
    expect(tutorialPlayerOf({ status: "authenticated", user: { id: "u-anna" }, token: "token-anna" })).toEqual(anna);
  });

  it("is a guest without an account, and while a sign-in has no account to show yet", () => {
    expect(tutorialPlayerOf({ status: "anonymous", user: null, token: null })).toEqual({ kind: "guest" });
    expect(tutorialPlayerOf({ status: "authenticated", user: null, token: "token-anna" })).toEqual({ kind: "guest" });
  });
});
