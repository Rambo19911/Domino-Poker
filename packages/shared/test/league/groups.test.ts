import { describe, expect, it } from "vitest";

import { league } from "../../src/index.js";

const { bandOf, bandsOf, clubBotOf, groupFor, LEAGUE_LEVELS, MARKED_BOTS } = league;

/** A small seeded generator, so that every run draws the same lots. */
function lots(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % below;
  };
}

/** How many people stand on each level, from `{ level: people }`. */
const countsOf = (people: Readonly<Record<number, number>>): number[] => LEAGUE_LEVELS.map((_, index) => people[index + 1] ?? 0);

/** One after another the people of these levels begin the week: who is with whom, by their levels. */
function groupsOf(expected: Readonly<Record<number, number>>, comers: readonly number[], lot = lots(1)): number[][] {
  const bands = bandsOf(countsOf(expected));
  const groups = new Map<string, { band: number; nr: number; levels: number[] }>();
  for (const level of comers) {
    const band = bandOf(bands, level);
    const there = [...groups.values()].filter((group) => group.band === band).map(({ nr, levels }) => ({ nr, people: levels.length }));
    const nr = groupFor(bands[band]!, there, lot);
    const group = groups.get(`${band}/${nr}`) ?? { band, nr, levels: [] };
    groups.set(`${band}/${nr}`, { ...group, levels: [...group.levels, level] });
  }
  return [...groups.values()].sort((a, b) => a.band - b.band || a.nr - b.nr).map(({ levels }) => levels);
}
/** The same people as last week. */
const allAgain = (people: Readonly<Record<number, number>>, lot?: (below: number) => number): number[][] =>
  groupsOf(people, Object.entries(people).flatMap(([level, count]) => Array<number>(count).fill(Number(level))), lot);

describe("who shares a group", () => {
  it("seven people on levels 1, 2 and 4 are one group", () => {
    expect(allAgain({ 1: 3, 2: 2, 4: 2 })).toEqual([[1, 1, 1, 2, 2, 4, 4]]);
  });

  it("one on 5 and one on 6 are one group, each measured by the club bot of the own level", () => {
    const groups = allAgain({ 5: 1, 6: 1 });
    expect(groups).toEqual([[5, 6]]);
    expect(groups[0]!.map(clubBotOf)).toEqual(["medium", "epic"]);
  });

  it("each group shows three bots, and the club bot of every level is one of them", () => {
    expect(MARKED_BOTS).toEqual(["medium", "hard", "epic"]);
    for (const [index] of LEAGUE_LEVELS.entries()) expect(MARKED_BOTS).toContain(clubBotOf(index + 1));
  });

  it("five on 5 and five on 6 are two groups", () => {
    expect(allAgain({ 5: 5, 6: 5 })).toEqual([Array(5).fill(5), Array(5).fill(6)]);
  });

  it("the only person of the whole league has a group", () => {
    expect(allAgain({ 1: 1 })).toEqual([[1]]);
    expect(allAgain({ 10: 1 })).toEqual([[10]]);
  });

  it.each<[string, Readonly<Record<number, number>>, string]>([
    ["nobody yet", {}, "1-10"],
    ["ten are enough for a level of its own", { 1: 10, 2: 10 }, "1 2-10"],
    ["nine are not, and go with the next", { 1: 9, 2: 10 }, "1-10"],
    ["nor are nine above ten, and go with those below", { 1: 10, 2: 9 }, "1-10"],
    ["the levels up to 5 without anybody go with the first above", { 6: 10, 7: 10 }, "1-6 7-10"],
    ["three above 5 go with those below", { 4: 10, 5: 10, 9: 3 }, "1-4 5-10"],
    ["four above 5 are enough", { 4: 10, 5: 10, 9: 4 }, "1-4 5 6-10"],
    ["three up to 5 go with those above", { 2: 3, 6: 10, 7: 10 }, "1-6 7-10"],
    ["four up to 5 are enough", { 2: 4, 6: 10, 7: 10 }, "1-5 6 7-10"],
    ["all levels full", { 1: 25, 2: 25, 3: 25, 4: 25, 5: 25, 6: 25, 7: 25, 8: 25, 9: 25, 10: 25 }, "1 2 3 4 5 6 7 8 9 10"],
    ["no more levels are joined than must be", { 1: 5, 2: 5, 3: 5, 4: 5, 5: 25, 6: 25, 7: 3, 8: 25, 9: 25, 10: 3 }, "1-2 3-4 5 6 7-8 9-10"]
  ])("%s", (_, people, bands) => {
    const names = bandsOf(countsOf(people)).map(({ from, to }) => (from === to ? `${from}` : `${from}-${to}`));
    expect(names.join(" ")).toBe(bands);
  });

  it("every level has its place, also one on which nobody was, and everybody is counted once", () => {
    const lot = lots(7);
    for (let run = 0; run < 2_000; run += 1) {
      const counts = LEAGUE_LEVELS.map(() => Math.max(0, lot(40) - 12));
      const bands = bandsOf(counts);
      expect(bands.flatMap(({ from, to }) => Array.from({ length: to - from + 1 }, (_, i) => from + i))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
      for (const [index, { from, to, expected }] of bands.entries()) {
        expect(expected).toBe(counts.slice(from - 1, to).reduce((sum, count) => sum + count, 0));
        for (let level = from; level <= to; level += 1) expect(bandOf(bands, level)).toBe(index);
      }
    }
  });
});

describe("the group of who comes", () => {
  it("is never larger than 25: the 26th opens another", () => {
    expect(allAgain({ 1: 25 }).map((group) => group.length)).toEqual([25]);
    expect(groupsOf({ 1: 25 }, Array<number>(26).fill(1)).map((group) => group.length)).toEqual([25, 1]);
    expect(groupsOf({}, Array<number>(75).fill(1)).map((group) => group.length)).toEqual([25, 25, 25]);
  });

  it("is one of two from the beginning when 26 are expected, and neither is left with a few", () => {
    const sizes = Array.from({ length: 1_000 }, (_, run) => allAgain({ 1: 26 }, lots(run)).map((group) => group.length));
    for (const [one, other] of sizes) {
      expect(one! + other!).toBe(26);
      expect(Math.min(one!, other!)).toBeGreaterThanOrEqual(6);
    }
  });

  it("is drawn: each free place is one lot", () => {
    const asked: number[] = [];
    const take = (ticket: number) => (below: number) => (asked.push(below), ticket);
    const band = { from: 1, to: 1, expected: 50 };
    const there = [{ nr: 0, people: 23 }, { nr: 1, people: 24 }];
    expect([0, 1, 2].map((ticket) => groupFor(band, there, take(ticket)))).toEqual([0, 0, 1]);
    expect(asked).toEqual([3, 3, 3]);
  });

  it("is found by its number, also when the second was opened before the first or an account was deleted", () => {
    const band = { from: 1, to: 1, expected: 50 };
    expect(groupFor(band, [{ nr: 1, people: 25 }], () => 0)).toBe(0);
    expect(groupFor(band, [{ nr: 1, people: 25 }], () => 24)).toBe(0);
    expect(groupFor({ ...band, expected: 1 }, [{ nr: 1, people: 25 }, { nr: 0, people: 24 }], () => 0)).toBe(0);
    expect(groupFor({ ...band, expected: 1 }, [{ nr: 1, people: 24 }, { nr: 0, people: 25 }], () => 0)).toBe(1);
  });

  // The second account would see the tiles first. It waits for the moment that seems best: at once, later, or
  // when its friend's group has not grown for long.
  it.each([
    ["at once", (_: number, since: number) => since === 0],
    ["after thirty others", (all: number) => all === 30],
    ["when the group has not grown for eight others", (_: number, since: number) => since === 8]
  ])("is that of a certain other person as seldom as chance has it, whenever one comes: %s", (_, isTheMoment) => {
    const RUNS = 4_000;
    let together = 0;
    for (let run = 0; run < RUNS; run += 1) {
      const lot = lots(run);
      const people = [0, 0, 0, 0];
      const join = (): number => {
        const nr = groupFor({ from: 1, to: 1, expected: 100 }, people.map((count, index) => ({ nr: index, people: count })), lot);
        people[nr]! += 1;
        return nr;
      };
      const friend = join();
      for (let all = 0, since = 0; all < 60 && !isTheMoment(all, since); all += 1) since = join() === friend ? 0 : since + 1;
      if (join() === friend) together += 1;
    }
    expect(together / RUNS).toBeGreaterThan(0.2);
    expect(together / RUNS).toBeLessThan(0.28);
  });
});
