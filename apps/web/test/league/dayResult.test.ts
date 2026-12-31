import { describe, expect, it } from "vitest";
import type { league } from "@domino-poker/shared";

import { resultOf, wayInGroup } from "../../lib/league/dayResult";
import { daysOf, groupOf, myLeague, personRow, todayCounted, WEEK } from "./answers";
import { TODAY } from "./leagueServer";

const counted = (name: string, points: number, today: number, isMe = false): league.LeagueRow => personRow(name, 1, points, { isMe, today: { state: "counted", points: today } });
const bot = (points: number): league.LeagueRow => ({ kind: "bot", bot: "epic", today: { state: "counted", points: 100 }, points });
/** Each row that is shown, by its name, with where it comes from. */
const way = (rows: readonly league.LeagueRow[]): readonly (readonly [string, number])[] | undefined =>
  wayInGroup(rows)?.rows.map(({ row, from }) => [row.kind === "bot" ? "bot" : row.player.name, from]);

describe("the way of the own row in the group", () => {
  const [ann, ben, cid, dan, eve] = [counted("Ann", 500, 90), counted("Ben", 450, 90), counted("Cid", 420, 90), counted("Dan", 390, 90), counted("Eve", 380, 90)] as const;

  it("goes over everybody who had more points without those of today, and each of them goes down by one", () => {
    expect(way([ann, counted("Me", 470, 60, true), ben, cid, dan])).toEqual([["Ann", 0], ["Me", 2], ["Ben", -1], ["Cid", -1], ["Dan", 0]]);
  });

  it("goes over a bot too, though that takes no place", () => {
    expect(way([counted("Me", 470, 60, true), bot(440), dan])).toEqual([["Me", 1], ["bot", -1], ["Dan", 0]]);
  });

  it("is none where the day has changed nothing: no points, or too few to come past somebody", () => {
    expect(way([ann, ben, counted("Me", 420, 0, true), cid])?.every(([, from]) => from === 0)).toBe(true);
    // As many as somebody who stands behind it now.
    expect(way([ann, counted("Me", 420, 0, true), cid])?.every(([, from]) => from === 0)).toBe(true);
    expect(way([ann, counted("Me", 470, 10, true), ben])?.every(([, from]) => from === 0)).toBe(true);
  });

  it("does not go over who had just as many: they shared a place", () => {
    expect(way([counted("Me", 470, 50, true), cid, dan])).toEqual([["Me", 0], ["Cid", 0], ["Dan", 0]]);
  });

  it("is seen in five rows, with the own one in the middle, or at the end of the list where it stands there", () => {
    const names = (rows: readonly league.LeagueRow[]) => way(rows)?.map(([name]) => name);
    const me = (points: number) => counted("Me", points, 0, true);
    const all = [ann, ben, cid, dan, eve];
    expect(names([me(600), ...all])).toEqual(["Me", "Ann", "Ben", "Cid", "Dan"]);
    expect(names([ann, ben, cid, me(400), dan, eve])).toEqual(["Ben", "Cid", "Me", "Dan", "Eve"]);
    expect(names([...all, me(1)])).toEqual(["Ben", "Cid", "Dan", "Eve", "Me"]);
    expect(names([ann, me(1)])).toEqual(["Ann", "Me"]);
  });

  it("begins in the last of these rows when it is longer than that", () => {
    const { rows } = groupOf(23, { isOver: true });
    const shown = wayInGroup(rows)!;
    expect(shown.gained).toBe(119);
    expect(shown.rows.map(({ from }) => from)).toEqual([0, 0, 2, -1, -1]);
  });

  it("is not known before today is counted for the player, or without them", () => {
    expect(wayInGroup(groupOf(23).rows)).toBeNull();
    expect(wayInGroup([])).toBeNull();
    expect(wayInGroup([ann, ben])).toBeNull();
  });
});

describe("the result of a day", () => {
  it("is its points once they are counted, and until then that they are", () => {
    expect(resultOf(null, TODAY)).toBe("counting");
    expect(resultOf(myLeague(), TODAY)).toBe("counting");
    expect(resultOf(myLeague({ days: daysOf([], { day: TODAY, state: "counting", mine: 41 }) }), TODAY)).toBe("counting");
    expect(resultOf(myLeague({ days: daysOf([], todayCounted(137)) }), TODAY)).toMatchObject({ points: 137 });
    // Midnight has passed over the open window.
    expect(resultOf(myLeague(), WEEK[1])).toMatchObject({ points: 131 });
  });

  it("of a week that is over is with that week: it is counted as a whole, and then no day of it is told", () => {
    expect(resultOf({ status: "counting" }, TODAY)).toBe("closing");
    expect(resultOf(myLeague(), "20261227")).toBeNull();
  });
});
