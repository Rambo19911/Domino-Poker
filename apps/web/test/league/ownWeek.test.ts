import { describe, expect, it } from "vitest";

import { locales } from "../../lib/i18n";
import { daysShown, gaugeOf, signed, weekdayOf } from "../../lib/league/ownWeek";
import { daysOf, myLeague, newcomer, todayCounted, WEEK } from "./answers";

const rounded = (gauge: ReturnType<typeof gaugeOf>) => Object.fromEntries(Object.entries(gauge).map(([name, at]) => [name, at === null ? null : Math.round(at)]));

describe("the bar of the week", () => {
  it("has the points to go up near its end, and what today has added to the rest", () => {
    expect(rounded(gaugeOf(myLeague()))).toEqual({ points: 35, today: 0, stay: 65, up: 90, afterUp: 0 });
    expect(rounded(gaugeOf(myLeague({ points: 482, days: daysOf([118, 131, 96], todayCounted(137)) })))).toEqual({ points: 48, today: 14, stay: 65, up: 90, afterUp: 0 });
  });

  it("is never longer than itself: with more points than are asked for the marks move", () => {
    expect(rounded(gaugeOf(myLeague({ points: 1_800 })))).toEqual({ points: 100, today: 0, stay: 36, up: 50, afterUp: 40 });
  });

  it("has one mark on the lowest and the highest level", () => {
    expect(rounded(gaugeOf(newcomer({ points: 0 })))).toMatchObject({ points: 0, stay: null, up: 90 });
    expect(rounded(gaugeOf(myLeague({ level: 10 })))).toMatchObject({ stay: 90, up: null });
  });
});

it("a day that was missed is one only once the player had begun", () => {
  const is = (before: (number | null)[], bestWeek: number | null) => daysShown({ days: daysOf(before), bestWeek }).map((day) => day.is).slice(0, 4);
  expect(is([null, 120, null], null)).toEqual(["empty", "points", "missed", "empty"]);
  expect(is([null, 120, null], 812)).toEqual(["missed", "points", "missed", "empty"]);
});

it("the days have their names in every language, by the day of the server", () => {
  expect(WEEK.map((day) => weekdayOf("en", day, "long"))).toEqual(["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]);
  for (const { code } of locales) for (const day of WEEK) expect(weekdayOf(code, day, "narrow").length, code).toBeLessThanOrEqual(2);
});

it("points that are added and taken off have their sign", () => {
  expect([41, -12, 0].map((points) => signed("en", points))).toEqual(["+41", "−12", "0"]);
});
