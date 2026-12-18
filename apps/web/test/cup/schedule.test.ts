import { describe, expect, it } from "vitest";

import { nextPollDelay, POLL, type PollInput } from "../../lib/cup/schedule";
import { OPENS, START } from "./views";

const MINUTE = 60_000;

function input(change: Partial<PollInput> = {}): PollInput {
  return {
    visible: true,
    lobby: true,
    arenaOpen: false,
    cup: { phase: "registration", startsAt: START, checkInOpensAt: OPENS },
    now: OPENS - 3 * 60 * MINUTE,
    failure: null,
    ...change
  };
}

describe("nextPollDelay: when the cup is asked for again", () => {
  it("never asks while the page is hidden", () => {
    expect(nextPollDelay(input({ visible: false }))).toBeNull();
    expect(nextPollDelay(input({ visible: false, arenaOpen: true, now: START - MINUTE }))).toBeNull();
  });

  it("never asks while another screen than the lobby is shown", () => {
    expect(nextPollDelay(input({ lobby: false }))).toBeNull();
  });

  it("asks every 30 seconds in the lobby", () => {
    expect(nextPollDelay(input())).toBe(30_000);
    expect(POLL.lobbyMs).toBe(30_000);
  });

  it("an open arena far from the start asks no faster than the lobby", () => {
    expect(nextPollDelay(input({ arenaOpen: true, now: START - 20 * MINUTE - 1 }))).toBe(30_000);
  });

  it("an open arena asks every 5 seconds from 20 minutes before the start", () => {
    expect(nextPollDelay(input({ arenaOpen: true, now: START - 20 * MINUTE, cup: cupIn("check_in") }))).toBe(5_000);
    expect(nextPollDelay(input({ arenaOpen: true, now: START - 6_000, cup: cupIn("check_in") }))).toBe(5_000);
    // The 20 minutes begin before check-in opens: the cup is still in registration then.
    expect(nextPollDelay(input({ arenaOpen: true, now: START - 18 * MINUTE, cup: cupIn("registration") }))).toBe(5_000);
  });

  it("the closed arena keeps to 30 seconds however near the start is", () => {
    expect(nextPollDelay(input({ now: START - 10 * MINUTE, cup: cupIn("check_in") }))).toBe(30_000);
  });

  it("an open arena asks every 5 seconds while the cup runs, and slows down once it is over", () => {
    expect(nextPollDelay(input({ arenaOpen: true, now: START + 40 * MINUTE, cup: cupIn("running") }))).toBe(5_000);
    expect(nextPollDelay(input({ arenaOpen: true, now: START + 3 * 60 * MINUTE, cup: cupIn("finished") }))).toBe(30_000);
    expect(nextPollDelay(input({ arenaOpen: true, now: START - MINUTE, cup: cupIn("cancelled") }))).toBe(30_000);
  });

  it("a cup that is being drawn is asked for every 5 seconds, arena open or not", () => {
    expect(nextPollDelay(input({ now: START + 1_000, cup: cupIn("starting") }))).toBe(5_000);
  });

  it("asks at the instant check-in opens and at the start, a moment after each", () => {
    expect(nextPollDelay(input({ now: OPENS - 10_000 }))).toBe(10_000 + POLL.afterInstantMs);
    expect(nextPollDelay(input({ now: START - 2_000, cup: cupIn("check_in") }))).toBe(2_000 + POLL.afterInstantMs);
    expect(nextPollDelay(input({ arenaOpen: true, now: START - 2_000, cup: cupIn("check_in") }))).toBe(
      2_000 + POLL.afterInstantMs
    );
  });

  it("an instant that has passed does not pull the next question nearer", () => {
    expect(nextPollDelay(input({ now: OPENS, cup: cupIn("check_in") }))).toBe(30_000);
    expect(nextPollDelay(input({ now: OPENS + 5, cup: cupIn("check_in") }))).toBe(30_000);
  });

  it("asks rarely where there is no cup, and before the first answer asks like a lobby", () => {
    expect(nextPollDelay(input({ cup: "absent" }))).toBe(POLL.absentMs);
    expect(POLL.absentMs).toBe(5 * MINUTE);
    expect(nextPollDelay(input({ cup: "unknown" }))).toBe(30_000);
  });

  it("waits a full minute after the server said it was asked too often", () => {
    expect(nextPollDelay(input({ failure: "rate_limited" }))).toBe(60_000);
    expect(nextPollDelay(input({ failure: "rate_limited", arenaOpen: true, now: START + 1, cup: cupIn("running") }))).toBe(
      60_000
    );
    expect(nextPollDelay(input({ failure: "rate_limited", now: OPENS - 1_000 }))).toBe(60_000);
    expect(nextPollDelay(input({ failure: "rate_limited", cup: "absent" }))).toBe(POLL.absentMs);
  });

  it("any other failure keeps the usual pace, so the data comes back by itself", () => {
    expect(nextPollDelay(input({ failure: "offline" }))).toBe(30_000);
    expect(nextPollDelay(input({ failure: "server" }))).toBe(30_000);
  });

  it("stays far below the server's limit of views an hour", () => {
    const fastest = Math.min(POLL.liveMs, POLL.lobbyMs);
    expect((60 * MINUTE) / fastest).toBeLessThanOrEqual(1_200 * 0.6);
  });
});

function cupIn(phase: Exclude<PollInput["cup"], string>["phase"]): PollInput["cup"] {
  return { phase, startsAt: START, checkInOpensAt: OPENS };
}
