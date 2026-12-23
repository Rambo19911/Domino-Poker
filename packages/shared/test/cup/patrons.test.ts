import { describe, expect, it } from "vitest";

import { DONATION_CHOICES, donationAmount, TOP_PATRONS, type TopPatrons } from "../../src/cup/donation.js";
import { CUP_STATES, newCup, type Cup } from "../../src/cup/lifecycle.js";
import { liveTopics, type LiveFacts, type PlayedFacts } from "../../src/cup/liveTopics.js";
import { cupView } from "../../src/cup/view.js";
import { keyOf } from "./keys.js";

const WEDNESDAY = Date.parse("2026-12-16T12:00:00Z");
const START = Date.parse("2026-12-19T08:00:00Z");
const CUP = newCup(WEDNESDAY);
const FIELD = { entries: 4, checkedIn: 4 };
const DONATED = donationAmount(300_000);
const PATRONS: TopPatrons = {
  count: 2,
  top: [
    { publicKey: keyOf("Anna"), name: "Anna", avatar: "avatar-02", amount: 250_000 },
    { gone: true, name: "Former player", amount: 50_000 }
  ]
};

describe("whether an account may give now, as `me.actions` tells it", () => {
  const donate = (cup: Cup, balance: number, now = WEDNESDAY) =>
    cupView({ cup, field: FIELD, now, account: { entry: undefined, balance } }).me?.actions.donate;

  it("it may with the smallest amount there is, and with less it is told what it lacks", () => {
    const smallest = Math.min(...DONATION_CHOICES);
    expect(donate(CUP, smallest)).toEqual({ allowed: true });
    expect(donate(CUP, smallest - 1)).toEqual({ allowed: false, reason: "CUP_INSUFFICIENT_COINS" });
  });

  it("until the start instant, and only while the cup is open", () => {
    const rich = 1_000_000;
    const closed = { allowed: false, reason: "CUP_DONATIONS_CLOSED" };
    for (const state of CUP_STATES) {
      const open = state === "registration" || state === "check_in";
      expect(donate({ ...CUP, state }, rich, START - 1), state).toEqual(open ? { allowed: true } : closed);
      expect(donate({ ...CUP, state }, rich, START), state).toEqual(closed);
      // The cup is closed for the poor too: that is what they are told.
      expect(donate({ ...CUP, state }, 0, START), state).toEqual(closed);
    }
  });
});

describe("the patrons of a cup", () => {
  it("are told with the cup, to a guest too: the first of them, and how many there are", () => {
    expect(TOP_PATRONS).toBe(5);
    expect(cupView({ cup: CUP, field: { ...FIELD, donated: DONATED }, patrons: PATRONS, now: WEDNESDAY }).cup).toMatchObject({ donated: 300_000, patrons: PATRONS });
  });

  it("are not there at all in a cup nobody gave to", () => {
    expect("patrons" in cupView({ cup: CUP, field: FIELD, now: WEDNESDAY }).cup).toBe(false);
  });
});

describe("the badge in the live topics", () => {
  const people = ["ann", "ben", "cid", "dan"];
  const seats = people.map((userId, index) => ({ userId, publicKey: keyOf(userId), points: 40 - index, exactBids: 0, lastRoundPoints: 0, place: index + 1, advanced: null }));
  const facts = (patrons: readonly string[]): LiveFacts => {
    const played: PlayedFacts = {
      cupId: CUP.id,
      state: "running",
      stages: [{ index: 0, rule: "heats", players: 4, tables: 1, lucky: 1, rounds: 1, state: "running", startsAt: START }],
      tables: [{ stage: 0, tableNo: 1, state: "complete", round: 1, seats: [seats[0]!, seats[1]!, seats[2]!, seats[3]!] }],
      players: people.map((userId) => ({ userId, name: userId, avatar: "avatar-02", state: "playing" as const, ...(patrons.includes(userId) ? { patron: true as const } : {}) }))
    };
    const given = patrons.length === 0 ? {} : { field: { ...FIELD, donated: DONATED }, patrons: PATRONS };
    return { now: START + 1, current: { ...CUP, state: "running" }, field: FIELD, last: undefined, played, live: [], ...given };
  };

  it("stands with the patron among the players of a stage and in the race, and with nobody else", () => {
    const topics = liveTopics(facts(["ben"]));
    expect(topics.summary.cup.patrons).toEqual(PATRONS);
    const row = { u: keyOf("ben"), n: "ben", a: "avatar-02", patron: true };
    expect(topics.stages[0]!.players.map(({ patron }) => patron)).toEqual([undefined, true, undefined, undefined]);
    expect(topics.stages[0]!.players[1]).toEqual(row);
    expect(topics.race!.rows).toEqual([{ ...row, t: 1, pts: 39, live: false }]);
  });

  it("no word of patrons is sent of a cup without them", () => {
    expect(JSON.stringify(liveTopics(facts([])))).not.toContain("patron");
  });
});
