import { describe, expect, it } from "vitest";

import { league } from "../../src/index.js";

const { ratingAfterGame, ratingAfterWeek, ratingInWeek, ratingOf } = league;
type Kept = league.RatingWeek;

const WEEK = "20270104";
const NEXT = "20270111";
let nr = 0;
/** Somebody who began the week with this rating. */
const who = (before: number): Kept => ({ userId: `p${(nr += 1)}`, week: WEEK, before, online: 0, league: 0 });
const times = <T>(count: number, make: (index: number) => T): T[] => Array.from({ length: count }, (_, index) => make(index));
const sum = (numbers: readonly number[]): number => numbers.reduce((total, one) => total + one, 0);
/** The same numbers from 0 up to, not including, `below` in every run. */
function draws(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (state * 48_271) % 2_147_483_647;
    return state % below;
  };
}

/** The kept rows after a game. The places are 1 to 4 in the order of the people unless they are given; `null` has left. */
const game = (people: readonly Kept[], places: readonly (number | null)[] = [1, 2, 3, 4]): Kept[] =>
  ratingAfterGame(people.map((rating, index) => ({ rating, place: places[index]! })));
/** The first of these after so many games against the same three, always with this place of their own. */
function games(count: number, me: Kept, others: readonly Kept[], place: number): Kept {
  const places = [place, ...[1, 2, 3, 4].filter((one) => one !== place)];
  return times(count, () => 0).reduce((now) => game([now, ...others], places)[0]!, me);
}
/** The kept rows after the week of a group, from the points of each; seven days unless they are given. */
const closed = (people: readonly Kept[], points: readonly number[], days: readonly number[] = points.map(() => 7)): Kept[] =>
  ratingAfterWeek(people.map((rating, index) => ({ rating, days: days[index]!, points: points[index]! })));
const newcomers = (count: number): Kept[] => times(count, () => who(1_000));

describe("a week", () => {
  it("never moves a rating by more than 40, whatever the games were", () => {
    expect(ratingOf(games(50, who(1_000), newcomers(3), 1))).toBe(1_040);
    expect(ratingOf(games(50, who(1_000), newcomers(3), 4))).toBe(960);

    const draw = draws(7);
    for (let round = 0; round < 200; round += 1) {
      let people = times(4, () => who(600 + draw(1_200)));
      const holds = (): void => {
        for (const kept of people) expect(Math.abs(ratingOf(kept) - kept.before)).toBeLessThanOrEqual(40);
      };
      for (let played = 0; played < draw(30); played += 1) {
        people = game(people, times(4, () => [1, 2, 3, 4, null][draw(5)]!));
        holds();
      }
      people = closed(people, times(4, () => draw(900)));
      holds();
    }
  });

  it("has one limit for the league and the online games together", () => {
    const online = games(6, who(1_000), newcomers(3), 1);
    expect(ratingOf(online)).toBe(1_036);
    expect(ratingOf(closed([online, who(1_000)], [500, 400])[0]!)).toBe(1_040);
    expect(ratingOf(closed([online, who(1_000)], [400, 500])[0]!)).toBe(1_016);
  });

  it("begins where the one before it ended, and somebody new stands at 1,000", () => {
    const first = ratingInWeek("anna", WEEK, undefined);
    expect(first).toEqual({ userId: "anna", week: WEEK, before: 1_000, online: 0, league: 0 });
    expect(ratingOf(undefined)).toBe(1_000);
    const after = closed([games(9, first, newcomers(3), 1), who(1_000)], [500, 400])[0]!;
    const second = ratingInWeek("anna", NEXT, after);
    expect(second).toEqual({ userId: "anna", week: NEXT, before: 1_040, online: 0, league: 0 });
    expect(ratingOf(games(9, second, newcomers(3), 1))).toBe(1_080);
  });

  it("goes on with its own row, and what comes late counts in the week that runs", () => {
    const after = games(2, who(1_000), newcomers(3), 1);
    expect(ratingInWeek(after.userId, WEEK, after)).toBe(after);
    const next = ratingInWeek(after.userId, NEXT, after);
    expect(ratingInWeek(after.userId, WEEK, next)).toBe(next);
  });

  it("ends the same in whatever order its games are counted, also after the closing", () => {
    const [me, ...others] = [who(1_230), who(980), who(1_400), who(1_000)] as const;
    const won = (now: Kept): Kept => game([now, ...others], [1, 2, 3, 4])[0]!;
    const left = (now: Kept): Kept => game([now, ...others], [null, 1, 2, 3])[0]!;
    const close = (now: Kept): Kept => closed([now, ...others], [300, 200, 500, 100])[0]!;
    const once = close(left(won(me)));
    for (const order of [[left, won, close], [close, won, left], [left, close, won]]) {
      expect(order.reduce((now, step) => step(now), me)).toEqual(once);
    }
    expect(close(once)).toEqual(once);
    expect(me).toMatchObject({ online: 0, league: 0 });
  });
});

describe("an online game", () => {
  // The ratings in the order of the places, and where they stand after it.
  it.each([
    ["four who are equal", [1_000, 1_000, 1_000, 1_000], [1_006, 1_002, 998, 994]],
    ["1,600 before three newcomers", [1_600, 1_000, 1_000, 1_000], [1_600, 1_004, 1_000, 996]],
    ["1,600 behind three newcomers", [1_000, 1_000, 1_000, 1_600], [1_008, 1_004, 1_000, 1_588]],
    ["a newcomer before three of 1,600", [1_000, 1_600, 1_600, 1_600], [1_012, 1_600, 1_596, 1_592]],
    ["a newcomer behind three of 1,600", [1_600, 1_600, 1_600, 1_000], [1_604, 1_600, 1_596, 1_000]],
    ["400 more: ten wins to one are expected", [1_400, 1_000, 1_000, 1_000], [1_401, 1_004, 1_000, 996]]
  ])("%s", (_, before, after) => {
    expect(game(before.map(who)).map(ratingOf)).toEqual(after);
  });

  it("is half a win for each of two who share a place", () => {
    expect(game(newcomers(4), [1, 1, 3, 4]).map(ratingOf)).toEqual([1_004, 1_004, 998, 994]);
  });

  it("puts who leaves behind everybody who stayed, whatever place the bot in the seat reached", () => {
    expect(game(newcomers(4), [1, null, 2, 4]).map(ratingOf)).toEqual([1_006, 994, 1_002, 998]);
    expect(game(newcomers(4), [1, null, null, 3]).map(ratingOf)).toEqual([1_006, 996, 996, 1_002]);
  });

  it("does not lose what is too little to be seen: ten wins of 0.37 are 4", () => {
    expect(ratingOf(games(10, who(1_600), newcomers(3), 1))).toBe(1_604);
  });
});

describe("a week of the league", () => {
  const strong = (count: number): Kept[] => times(count, () => who(1_600));

  // The ratings and the points of the week, and where the ratings stand after it.
  it.each([
    ["a newcomer who beats four of 1,600", [1_000, 1_600, 1_600, 1_600, 1_600], [900, 800, 700, 600, 500], [1_039, 1_605, 1_595, 1_585, 1_575]],
    ["a newcomer who beats one of four of 1,600", [1_000, 1_600, 1_600, 1_600, 1_600], [550, 800, 700, 600, 500], [1_009, 1_615, 1_605, 1_595, 1_575]],
    ["a newcomer who beats nobody", [1_000, 1_600, 1_600, 1_600, 1_600], [90, 800, 700, 600, 500], [999, 1_615, 1_605, 1_595, 1_585]],
    ["1,600 who beats three newcomers", [1_600, 1_000, 1_000, 1_000], [900, 300, 200, 100], [1_601, 1_013, 1_000, 986]],
    ["1,600 whom three newcomers beat", [1_600, 1_000, 1_000, 1_000], [100, 400, 300, 200], [1_561, 1_026, 1_013, 1_000]],
    ["equal points, half a win for each", [1_000, 1_000, 1_000], [400, 400, 400], [1_000, 1_000, 1_000]],
    ["equal points of 1,600 and three newcomers", [1_600, 1_000, 1_000, 1_000], [400, 400, 400, 400], [1_581, 1_006, 1_006, 1_006]]
  ])("%s", (_, before, points, after) => {
    expect(closed(before.map(who), points).map(ratingOf)).toEqual(after);
  });

  it("is worth the same in a large group: half of 40 for the first of 25 equal people", () => {
    const after = closed(newcomers(25), times(25, (index) => 900 - index)).map(ratingOf);
    expect([after[0], after[12], after[24]]).toEqual([1_020, 1_000, 980]);
  });

  it("moves nobody who is alone", () => {
    const [me] = strong(1);
    expect(closed([me!], [900])).toEqual([me]);
    expect(closed([], [])).toEqual([]);
  });

  it("leaves out who finished no game: nobody has beaten them, and they lose nothing", () => {
    const people = newcomers(4);
    const after = closed(people, [400, 0, 300, 0], [7, 0, 5, 1]);
    expect(after.map(({ userId }) => userId)).toEqual([people[0]!.userId, people[2]!.userId, people[3]!.userId]);
    expect(after.map(ratingOf)).toEqual([1_020, 1_000, 980]);
    expect(closed([...strong(1), ...newcomers(2)], [0, 0, 0], [0, 0, 0])).toEqual([]);
  });

  it("compares those who are left when an account was deleted before the closing", () => {
    const people = newcomers(4);
    expect(closed(people, [400, 300, 200, 100]).map(ratingOf)).toEqual([1_020, 1_007, 993, 980]);
    expect(closed(people.slice(0, 3), [400, 300, 200]).map(ratingOf)).toEqual([1_020, 1_000, 980]);
  });

  it("does not ask in which order the people are read", () => {
    const draw = draws(3);
    const people = times(25, () => who(500 + draw(1_500)));
    const points = people.map(() => draw(40) * 10);
    const byId = (rows: readonly Kept[]) => new Map(rows.map((row) => [row.userId, row]));
    expect(byId(closed([...people].reverse(), [...points].reverse()))).toEqual(byId(closed(people, points)));
  });
});

describe("what people win and lose among themselves", () => {
  it("is kept in thousandths of a point", () => {
    expect(game(newcomers(4)).map(({ online }) => online)).toEqual([6_000, 2_000, -2_000, -6_000]);
    expect(closed(newcomers(3), [300, 200, 100]).map(({ league: moved }) => moved)).toEqual([20_000, 0, -20_000]);
  });

  it("is nothing in sum before the limit, and always in whole numbers", () => {
    const draw = draws(11);
    for (let round = 0; round < 40; round += 1) {
      for (let size = 1; size <= 25; size += 1) {
        const group = times(size, () => who(100 + draw(2_600)));
        const moved = closed(group, group.map(() => draw(105) * 10)).map((kept) => kept.league);
        expect(sum(moved)).toBe(0);
        expect(moved.every(Number.isInteger)).toBe(true);
      }
      const table = times(4, () => who(100 + draw(2_600)));
      const moved = game(table, times(4, () => [1, 2, 3, 4, null][draw(5)]!)).map(({ online }) => online);
      expect(sum(moved)).toBe(0);
      expect(moved.every(Number.isInteger)).toBe(true);
    }
  });
});
