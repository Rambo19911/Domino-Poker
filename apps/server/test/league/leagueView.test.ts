import { expect, it } from "vitest";

import type { DayBots, EndedWeek, GroupMember, LeagueCareer, LeagueGroup } from "../../src/league/LeagueStore.js";
import { groupTable, myLeague, playerCard } from "../../src/league/leagueView.js";
import { publicKeyOf } from "../cup/keys.js";
import { dayName, on } from "./leagueWorld.js";

const [YESTERDAY, TODAY] = [dayName(0), dayName(1)];
const member = (userId: string, level: number, days: Readonly<Record<string, number>>): GroupMember => ({
  userId, publicKey: publicKeyOf(userId), name: userId, avatar: "avatar-01", level, days: new Map(Object.entries(days)), hasPlayedToday: TODAY in days
});
const groupOf = (members: readonly GroupMember[], bots: Readonly<Record<string, DayBots>>): LeagueGroup => ({ members, bots: new Map(Object.entries(bots)) });
const rowsOf = (group: LeagueGroup) => groupTable("ann", on(1), group, new Map()).rows;
const bots = (group: LeagueGroup) => Object.fromEntries(rowsOf(group).flatMap((row) => (row.kind === "bot" ? [[row.bot, [row.today, row.points]]] : [])));

it("a game that ends between the reading of the people and that of the bots tells nothing of the bots yet", () => {
  const before = groupOf([member("ann", 1, { [YESTERDAY]: 5 })], { [YESTERDAY]: { medium: 5, hard: 6, epic: 7 } });
  const between = groupOf([...before.members], { [YESTERDAY]: { medium: 5, hard: 6, epic: 7 }, [TODAY]: { medium: 70, hard: 71, epic: 72 } });
  expect(rowsOf(between)).toEqual(rowsOf(before));
});

it("a day that the server's own bot has completed: a bot without a result has not played it, and one with a result is measured by that bot", () => {
  const group = groupOf([member("ann", 6, { [TODAY]: 5 })], { [TODAY]: { medium: 31, server: 11 } });
  expect(bots(group)).toEqual({ medium: [{ state: "counted", points: 120 }, 120], hard: [{ state: "notPlayed" }, 0], epic: [{ state: "notPlayed" }, 0] });
});

it("while the club bot plays all of the day is counted later, but for a bot that only the lower levels are measured by", () => {
  const group = groupOf([member("ann", 6, { [TODAY]: 5 }), member("bob", 5, { [TODAY]: 36 })], { [TODAY]: { medium: 31, hard: 40 } });
  expect(bots(group)).toEqual({ medium: [{ state: "counting" }, 0], hard: [{ state: "counting" }, 0], epic: [{ state: "counting" }, 0] });
  expect(rowsOf(group).flatMap((row) => (row.kind === "person" ? [[row.player.name, row.place, row.today, row.points]] : []))).toEqual([
    ["bob", 1, { state: "counted", points: 140 }, 140],
    ["ann", 2, { state: "counting" }, 0]
  ]);
});

it("in a group of two club bots who has fewer points may be the one that goes up", () => {
  const group = groupOf([member("ann", 5, { [YESTERDAY]: 560 }), member("bob", 4, { [YESTERDAY]: 480 })], { [YESTERDAY]: { medium: 0 } });
  expect(rowsOf(group).flatMap((row) => (row.kind === "person" ? [[row.player.name, row.points, row.goesUp]] : []))).toEqual([["ann", 695, false], ["bob", 615, true]]);
});

const LAST: EndedWeek = { week: "20270104", level: 3, newLevel: 3, days: 1, points: 200, place: 1, people: 2, bestBefore: null, topWeeks: 0, rating: null };
const mineAfter = (last: Partial<EndedWeek>, career: Partial<LeagueCareer> = {}) =>
  myLeague({ now: on(0), isOn: true, run: undefined, group: undefined, userId: "ann", career: { level: 3, bestLevel: 3, away: 0, shownWeek: null, missed: [], last: { ...LAST, ...last }, ...career } });
const resultAfter = (last: Partial<EndedWeek>) => mineAfter(last).closed!.result!;

it("a group is won with one finished game, but not with none, nor by who is alone", () => {
  expect([{}, { days: 0, points: 0 }, { people: 1 }, { place: 2 }].map((last) => resultAfter(last).hasWon)).toEqual([true, false, false, false]);
});

it("the best week is one with more points than every earlier one: as many are no new best, nor is the first week of all", () => {
  expect([null, 199, 200, 201].map((bestBefore) => resultAfter({ bestBefore }).isBest)).toEqual([false, true, false, false]);
  expect([mineAfter({ points: 0 }).bestWeek, mineAfter({ bestBefore: 201 }).bestWeek]).toEqual([0, 201]);
});

it("who has missed no week was not away, whatever their level is now", () => {
  expect(mineAfter({ newLevel: 4 }, { shownWeek: LAST.week }).closed).toBeNull();
});

it("the line of a rating goes back twelve weeks, this one with them", () => {
  const ratings = ["20270111", "20261026", "20261019"].map((week, n) => ({ userId: "ann", week, before: 1_000 + n, online: 0, league: 0 }));
  expect(playerCard({ league: null, ratings }, on(0)).rating).toEqual({ now: 1_000, weeks: [{ week: "20261026", rating: 1_001 }, { week: "20270111", rating: 1_000 }] });
});
