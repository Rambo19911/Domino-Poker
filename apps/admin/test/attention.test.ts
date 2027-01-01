import { describe, expect, it } from "vitest";

import { attentionOf, type AttentionSources } from "../lib/attention";
import { cupOf, NOW as CUP_NOW, overviewOf, RUNNING } from "./cupFixtures";
import { ARRIVED, FAILED, IDLE, NOW, STALLED } from "./updateFixtures";

const NOTHING: AttentionSources = { update: null, cup: null, switches: [], suspicious: [], teams: [], reports: 0 };
const said = (sources: Partial<AttentionSources>) => attentionOf({ ...NOTHING, ...sources }).map(({ text, href, alarm }) => [text, href, alarm]);

describe("what needs a look", () => {
  it("is nothing when all is well, or nothing is known", () => {
    expect(said({})).toEqual([]);
    expect(said({ update: IDLE, cup: overviewOf([cupOf({ state: "paid" })]) })).toEqual([]);
  });

  it("is an update that waits, and one that went wrong first", () => {
    expect(said({ update: ARRIVED })).toEqual([["8.4 has just arrived", "/update", false]]);
    expect(said({ update: STALLED })[0]).toEqual(["The updater did not come for 8.4", "/update", true]);
    expect(said({ update: FAILED }).some(([, , alarm]) => alarm)).toBe(true);
    expect(NOW).toBeGreaterThan(0);
  });

  it("is a challenge that starts within a day, runs, stands still or cannot pay", () => {
    const soon = cupOf({ startsAt: CUP_NOW + 3 * 3_600_000, localStart: "2026-12-19T13:50" });
    expect(said({ cup: overviewOf([soon]) })).toEqual([["Challenge starts at 13:50 (3 registered)", "/cup", false]]);
    expect(said({ cup: overviewOf([cupOf({ startsAt: CUP_NOW + 25 * 3_600_000 })]) })).toEqual([]);
    expect(said({ cup: overviewOf([{ ...RUNNING, halted: null, settlement: null }]) })).toEqual([["Challenge is running", "/cup", false]]);
    expect(said({ cup: overviewOf([{ ...RUNNING, halted: "x" }]) })[0]).toEqual([`Challenge ${RUNNING.id} is halted`, "/cup", true]);
    expect(said({ cup: overviewOf([cupOf({ state: "finished", settlement: { kind: "stop", problem: "x" } })]) })).toEqual([["Challenge cup-2026-W51 waits to be settled", "/cup", true]]);
  });

  it("is a server that does not conduct the challenge", () => {
    const { conductor } = overviewOf([]);
    expect(said({ cup: overviewOf([], { conductor: { ...conductor, outage: "paused" } }) })).toEqual([["Challenge: No heartbeat for over a minute: live tables are paused", "/cup", true]]);
  });

  it("is each part of the game that is switched off, with the way to switch it on", () => {
    const part = (key: string, on: boolean) => ({ key, on, whenOff: "x", lastChange: null });
    expect(said({ switches: [part("social", true), part("inviteBonus", false), part("partAddedLater", false)] })).toEqual([
      ["Switched off: Invite bonus", "/switches", false],
      ["Switched off: Part added later", "/switches", false]
    ]);
  });

  it("is a player whose password somebody tries, with the way to the logins", () => {
    expect(said({ suspicious: [{ id: "u/1", username: "Ben", failedAttempts: 6 }] })).toEqual([["Ben: 6 failed logins in 7 days", "/players/u%2F1#logins", false]]);
  });

  it("is a team with a word in its name that is blocked by now, with the way to give it another", () => {
    expect(said({ teams: [{ id: "owls", name: "Bad Owls", tag: "OWL" }] })).toEqual([["Team Bad Owls [OWL]: its name or tag may not be used any more", "/teams/owls#name", false]]);
  });

  it("is the reports of letters that are open, with the way to them", () => {
    expect(said({ reports: 3 })).toEqual([["Reports of letters: 3 open", "/reports", false]]);
    expect(said({ reports: null })).toEqual([]);
  });

  it("has the alarms before the rest", () => {
    const { conductor } = overviewOf([]);
    const all = attentionOf({ ...NOTHING, update: ARRIVED, cup: overviewOf([], { conductor: { ...conductor, outage: "paused" } }) });
    expect(all.map(({ alarm }) => alarm)).toEqual([true, false]);
  });
});
