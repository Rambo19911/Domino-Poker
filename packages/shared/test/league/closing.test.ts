import { describe, expect, it } from "vitest";

import { league } from "../../src/index.js";

const { bandsOf, closeWeek, LEAGUE_LEVELS } = league;
type Player = league.LeaguePlayer;

const NOBODY = bandsOf(LEAGUE_LEVELS.map(() => 0));
let nr = 0;
/** Somebody with a game in the week: on this level with so many points. */
const plays = (level: number, points: number, { days = 7, away = 0, group = "g" } = {}): Player => ({
  userId: `p${(nr += 1)}`,
  level,
  away,
  entry: { group, days, points }
});
const isAway = (level: number, away = 0): Player => ({ userId: `p${(nr += 1)}`, level, away, entry: null });
const times = <T>(count: number, make: (index: number) => T): T[] => Array.from({ length: count }, (_, index) => make(index));

const close = (players: readonly Player[], { playable = true, bands = NOBODY } = {}) => closeWeek({ players, playable, bands });
/** The levels after the week, in the order of the players. */
const levelsAfter = (players: readonly Player[], week = {}): number[] => {
  const after = new Map(close(players, week).players.map(({ userId, level }) => [userId, level]));
  return players.map(({ userId }) => after.get(userId)!);
};
const entriesOf = (players: readonly Player[], week = {}) => {
  const after = new Map(close(players, week).entries.map((entry) => [entry.userId, entry]));
  return players.map(({ userId }) => after.get(userId));
};

/** Somebody else played, so that the week counts. */
const other = (): Player => plays(1, 0, { group: "other" });
/** The person after these weeks, one after another: `null` is a week without a game, a number the points of one with. */
function after(level: number, weeks: readonly (number | null)[], playable = true): { level: number; away: number } {
  let now = { level, away: 0 };
  for (const points of weeks) {
    const me = points === null ? isAway(now.level, now.away) : plays(now.level, points, { away: now.away });
    const next = close([me, other()], { playable }).players.find(({ userId }) => userId === me.userId)!;
    now = { level: next.level, away: next.away };
  }
  return now;
}

describe("the points of the week", () => {
  // Level, points from which one goes up, points below which one falls.
  it.each<[number, number | null, number | null]>([
    [1, 150, null],
    [2, 300, null],
    [3, 450, 150],
    [4, 600, 300],
    [5, 700, 450],
    [6, 800, 550],
    [7, 900, 650],
    [8, 1_000, 750],
    [9, 1_050, 800],
    [10, null, 850]
  ])("level %i goes up from %s and falls below %s, by one level at a time", (level, up, down) => {
    if (up !== null) expect(levelsAfter([plays(level, up), plays(level, up - 1), plays(level, 9_999)])).toEqual([level + 1, level, level + 1]);
    if (down !== null) expect(levelsAfter([plays(level, down), plays(level, down - 1), plays(level, 0)])).toEqual([level, level - 1, level - 1]);
    if (up === null) expect(levelsAfter([plays(level, 9_999)])).toEqual([level]);
    if (down === null) expect(levelsAfter([plays(level, 0)])).toEqual([level]);
  });

  it("are asked for by the own level, also in a group that levels share", () => {
    expect(levelsAfter([plays(1, 300), plays(2, 300), plays(3, 300), plays(4, 299), plays(5, 299), plays(6, 800)])).toEqual([2, 3, 3, 3, 4, 7]);
  });

  it("are those of the whole week, also for who began on Saturday", () => {
    expect(levelsAfter([plays(1, 176, { days: 2 }), plays(4, 176, { days: 2 })])).toEqual([2, 3]);
  });
});

describe("a large group", () => {
  const enough = (count: number): Player[] => times(count, (index) => plays(1, 500 - index));

  it("sends up everybody with enough points while it has 19 people, and the five best from 20 on", () => {
    expect(levelsAfter(enough(19))).toEqual(Array(19).fill(2));
    expect(levelsAfter(enough(20))).toEqual([...Array(5).fill(2), ...Array(15).fill(1)]);
    expect(levelsAfter(enough(25))).toEqual([...Array(5).fill(2), ...Array(20).fill(1)]);
  });

  it("sends up both of two with equal points at the fifth place, and nobody after them", () => {
    const points = [500, 490, 480, 470, 400, 400, 399, ...Array<number>(13).fill(200)];
    expect(levelsAfter(points.map((one) => plays(1, one))).filter((level) => level === 2)).toHaveLength(6);
  });

  it("sends up all who are equal, however many they are", () => {
    expect(levelsAfter(times(22, () => plays(1, 200)))).toEqual(Array(22).fill(2));
  });

  it("counts among the five only who has the points of the own level and can go up at all", () => {
    const ahead = [...times(4, () => plays(10, 2_000)), ...times(4, () => plays(5, 690))];
    const beginners = times(12, (index) => plays(1, 300 - index));
    expect(levelsAfter([...ahead, ...beginners])).toEqual([...Array(4).fill(10), ...Array(4).fill(5), ...Array(5).fill(2), ...Array(7).fill(1)]);
  });

  it("sends up nobody when nobody has the points", () => {
    expect(levelsAfter(times(20, () => plays(2, 299)))).toEqual(Array(20).fill(2));
  });

  it("is counted by itself: two groups of ten are not one of twenty", () => {
    const players = times(20, (index) => plays(1, 500 - index, { group: index % 2 === 0 ? "a" : "b" }));
    expect(levelsAfter(players)).toEqual(Array(20).fill(2));
  });

  it("is not large any more when somebody has deleted the account, and the places close up", () => {
    const left = enough(20).slice(1);
    expect(levelsAfter(left)).toEqual(Array(19).fill(2));
    expect(entriesOf(left).map((entry) => entry?.place)).toEqual(times(19, (index) => index + 1));
  });
});

describe("an absence", () => {
  it("costs two levels however long it lasts: five weeks from level 8 end on 6", () => {
    expect([1, 2, 3, 5, 30].map((weeks) => after(8, Array<null>(weeks).fill(null)).level)).toEqual([7, 6, 6, 6, 6]);
  });

  it("takes nobody below level 2", () => {
    expect(after(3, [null]).level).toBe(2);
    expect(after(3, [null, null, null]).level).toBe(2);
    expect([1, 2].map((level) => after(level, [null, null]).level)).toEqual([1, 2]);
  });

  it("costs no third level in the week in which one comes back, and ends with that week", () => {
    const months = Array<null>(12).fill(null);
    expect(after(8, [...months, 260])).toEqual({ level: 6, away: 0 });
    expect(after(8, [...months, 260, 260]).level).toBe(5);
    expect(after(8, [...months, 800]).level).toBe(7);
  });

  it("begins anew after one game", () => {
    expect(after(9, [null, 0, null, null]).level).toBe(5);
    expect(after(9, [null, null, 0, null, null, null]).level).toBe(5);
  });

  it("ends with a single finished game", () => {
    const back = plays(8, 135, { days: 1, away: 1 });
    expect(close([back]).players).toEqual([{ userId: back.userId, level: 7, away: 0 }]);
  });

  it("is also a week in which no game was finished", () => {
    const started = plays(8, 0, { days: 0, away: 2 });
    expect(close([started, other()]).players[0]).toEqual({ userId: started.userId, level: 8, away: 3 });
  });
});

describe("a week that could not be played", () => {
  it("lets nobody fall and is no part of an absence, and who has the points goes up all the same", () => {
    expect(levelsAfter([isAway(8), plays(8, 100, { days: 1 }), plays(8, 1_000)], { playable: false })).toEqual([8, 8, 9]);
    expect(after(8, [null, null, null], false)).toEqual({ level: 8, away: 0 });
    expect(after(8, [100], false)).toEqual({ level: 8, away: 0 });
  });

  it("is also one in which nobody finished a game", () => {
    expect(levelsAfter([isAway(8), isAway(3), plays(8, 0, { days: 0 })])).toEqual([8, 3, 8]);
    expect(close([])).toEqual({ entries: [], players: [], bands: NOBODY });
  });

  it("does not hide how many people there are: the next week expects as many as this one did", () => {
    const bands = bandsOf([30, 30, 0, 0, 0, 0, 0, 0, 0, 0]);
    const few = times(3, () => plays(1, 0));
    expect(close(few, { playable: false, bands }).bands).toEqual(bands);
    expect(close([], { bands }).bands).toEqual(bands);
    expect(close(few, { bands }).bands).toEqual([{ from: 1, to: 10, expected: 3 }]);
    // More came in the days there were than were expected: the league has just begun.
    expect(close(few, { playable: false }).bands).toEqual([{ from: 1, to: 10, expected: 3 }]);
  });
});

describe("the prize", () => {
  it("is a fifth for each finished day, and the whole of it from five on", () => {
    expect(entriesOf(times(8, (days) => plays(3, 200, { days }))).map((entry) => entry?.reward)).toEqual([
      0, 3_000, 6_000, 9_000, 12_000, 15_000, 15_000, 15_000
    ]);
  });

  it("is that of the level of the week, for who goes up and for who falls", () => {
    expect(entriesOf([plays(9, 1_050), plays(10, 0)])).toMatchObject([{ newLevel: 10, reward: 45_000 }, { newLevel: 9, reward: 50_000 }]);
  });
});

describe("the places", () => {
  it("go by the points of the week in the own group, and equal points share one", () => {
    const players = [plays(1, 90), plays(1, 200), plays(1, 90), plays(1, 10), plays(1, 50, { group: "b" })];
    expect(entriesOf(players).map((entry) => entry?.place)).toEqual([2, 1, 2, 4, 1]);
  });

  it("are for who has begun the week: the others get neither a place nor a prize", () => {
    const [mine, absent] = entriesOf([plays(1, 90), isAway(1)]);
    expect(mine).toMatchObject({ place: 1, newLevel: 1, reward: 5_000 });
    expect(absent).toBeUndefined();
  });
});

describe("the week after", () => {
  it("expects who finished a game, on the levels they stand on now", () => {
    const players = [...times(10, () => plays(5, 700)), ...times(10, () => plays(5, 500)), plays(5, 0, { days: 0 }), isAway(4)];
    expect(close(players).bands).toEqual([
      { from: 1, to: 5, expected: 10 },
      { from: 6, to: 10, expected: 10 }
    ]);
  });
});

describe("a closing that breaks off and begins again", () => {
  it("ends the same, in whatever order the people are read", () => {
    const players = times(60, (index) => (index % 7 === 0 ? isAway(1 + (index % 10), index % 4) : plays(1 + (index % 10), (index * 97) % 1_200, { group: `g${index % 3}`, days: index % 8 })));
    const before = structuredClone(players);
    const byId = <T extends { userId: string }>(rows: readonly T[]): T[] => [...rows].sort((a, b) => a.userId.localeCompare(b.userId));
    const first = close(players);
    const again = close([...players].reverse());
    expect(byId(again.entries)).toEqual(byId(first.entries));
    expect(byId(again.players)).toEqual(byId(first.players));
    expect(again.bands).toEqual(first.bands);
    expect(players).toEqual(before);
    expect(first.players).toHaveLength(60);
  });
});
