import { describe, expect, it } from "vitest";

import type { SeatNo } from "../../src/cup/draw.js";
import { plan, type AdvancingStage } from "../../src/cup/plan.js";
import {
  advancers,
  rankTable,
  runnersUpRace,
  type SeatResult,
  type TableResult
} from "../../src/cup/rank.js";
import { tieKey } from "../../src/cup/seed.js";
import { keyOf } from "./keys.js";

const SEED = Uint8Array.from({ length: 32 }, (_, i) => (i * 13 + 5) & 0xff);
const STAGE = 0;

type Score = readonly [points: number, exactBids: number, lastRoundPoints: number];

function person(tableNo: number, seat: SeatNo, userId: string, [points, exactBids, lastRoundPoints]: Score): SeatResult {
  return { kind: "user", seat, userId, points, exactBids, lastRoundPoints, tieKey: tieKey(SEED, STAGE, tableNo, keyOf(userId)) };
}

function bot(seat: SeatNo, [points, exactBids, lastRoundPoints]: Score): SeatResult {
  return { kind: "filler", seat, points, exactBids, lastRoundPoints };
}

/** A table from `[name, points, exactBids, lastRoundPoints]` rows; the name "bot" makes a filler. */
function table(tableNo: number, rows: ReadonlyArray<readonly [string, ...Score]>): TableResult {
  return {
    tableNo,
    seats: rows.map(([name, ...score], i) =>
      name === "bot" ? bot(i as SeatNo, score) : person(tableNo, i as SeatNo, name, score)
    )
  };
}

/** Two user ids for one table, the first holding the smaller (winning) tie key. */
function tiePair(tableNo: number, a: string, b: string): [winner: string, loser: string] {
  return tieKey(SEED, STAGE, tableNo, keyOf(a)) < tieKey(SEED, STAGE, tableNo, keyOf(b)) ? [a, b] : [b, a];
}

/** One user id at each of two tables, the first holding the smaller tie key. */
function tiePairAcrossTables(): [winner: readonly [number, string], loser: readonly [number, string]] {
  const a = [1, "ann"] as const;
  const b = [2, "ben"] as const;
  return tieKey(SEED, STAGE, 1, keyOf("ann")) < tieKey(SEED, STAGE, 2, keyOf("ben")) ? [a, b] : [b, a];
}

const shown = (seats: ReturnType<typeof rankTable>): string[] =>
  seats.map((seat) => (seat.kind === "user" ? `${seat.place}:${seat.userId}` : `bot@${seat.seat}`));

const heats = (n: number): AdvancingStage => plan(n)[0] as AdvancingStage;
const stageWithRule = (rule: "top2" | "win"): AdvancingStage =>
  plan(298).find((stage) => stage.rule === rule) as AdvancingStage;
const ids = (standings: ReadonlyArray<{ userId: string }>): string[] => standings.map((s) => s.userId);

describe("rankTable: the tie chain, one step at a time", () => {
  it("step 1: more points wins, whatever the later steps say", () => {
    const [keyWinner, keyLoser] = tiePair(1, "ann", "ben");
    const seats = table(1, [
      [keyWinner, 70, 3, 30],
      [keyLoser, 75, 0, 5],
      ["cid", 10, 0, 0],
      ["dan", 5, 0, 0]
    ]).seats;

    expect(shown(rankTable(seats))).toEqual([`1:${keyLoser}`, `2:${keyWinner}`, "3:cid", "4:dan"]);
  });

  it("step 2: on equal points, more exactly made bids wins", () => {
    const [keyWinner, keyLoser] = tiePair(1, "ann", "ben");
    const seats = table(1, [
      [keyWinner, 70, 1, 30],
      [keyLoser, 70, 2, 5],
      ["cid", 10, 0, 0],
      ["dan", 5, 0, 0]
    ]).seats;

    expect(shown(rankTable(seats))).toEqual([`1:${keyLoser}`, `2:${keyWinner}`, "3:cid", "4:dan"]);
  });

  it("step 3: on equal points and bids, more points in the last played round wins", () => {
    const [keyWinner, keyLoser] = tiePair(1, "ann", "ben");
    const seats = table(1, [
      [keyWinner, 70, 2, 20],
      [keyLoser, 70, 2, 25],
      ["cid", 10, 0, 0],
      ["dan", 5, 0, 0]
    ]).seats;

    expect(shown(rankTable(seats))).toEqual([`1:${keyLoser}`, `2:${keyWinner}`, "3:cid", "4:dan"]);
  });

  it("step 4: when everything is equal, the smaller tie key wins", () => {
    const [keyWinner, keyLoser] = tiePair(1, "ann", "ben");
    const seats = table(1, [
      [keyLoser, 70, 2, 25],
      [keyWinner, 70, 2, 25],
      ["cid", 10, 0, 0],
      ["dan", 5, 0, 0]
    ]).seats;

    expect(shown(rankTable(seats))).toEqual([`1:${keyWinner}`, `2:${keyLoser}`, "3:cid", "4:dan"]);
    expect(shown(rankTable([...seats].reverse()))).toEqual(shown(rankTable(seats)));
  });

  it("orders four fully tied players by tie key alone, however they are listed", () => {
    const names = ["ann", "ben", "cid", "dan"];
    const byKey = [...names].sort((a, b) => (tieKey(SEED, STAGE, 1, keyOf(a)) < tieKey(SEED, STAGE, 1, keyOf(b)) ? -1 : 1));
    const seats = table(1, names.map((name) => [name, 40, 1, 10] as const)).seats;
    const expected = byKey.map((name, i) => `${i + 1}:${name}`);

    expect(shown(rankTable(seats))).toEqual(expected);
    expect(shown(rankTable([seats[2]!, seats[0]!, seats[3]!, seats[1]!]))).toEqual(expected);
  });
});

describe("rankTable: bots", () => {
  it("lists a bot where its score puts it, but places only people: the best person is 1st", () => {
    const seats = table(1, [
      ["ann", 60, 1, 20],
      ["bot", 100, 3, 40],
      ["ben", 80, 2, 30],
      ["cid", 40, 0, 10]
    ]).seats;

    expect(shown(rankTable(seats))).toEqual(["bot@1", "1:ben", "2:ann", "3:cid"]);
  });

  it("puts a person ahead of a bot with exactly the same score", () => {
    const seats = table(1, [
      ["bot", 50, 1, 20],
      ["ann", 50, 1, 20],
      ["ben", 90, 2, 30],
      ["cid", 10, 0, 0]
    ]).seats;

    expect(shown(rankTable(seats))).toEqual(["1:ben", "2:ann", "bot@0", "3:cid"]);
    expect(shown(rankTable([...seats].reverse()))).toEqual(["1:ben", "2:ann", "bot@0", "3:cid"]);
  });

  it("compares a bot with a person by the same three score steps", () => {
    const byBids = table(1, [["ann", 50, 1, 30], ["bot", 50, 2, 10], ["ben", 5, 0, 0], ["cid", 0, 0, 0]]).seats;
    const byLastRound = table(1, [["ann", 50, 2, 10], ["bot", 50, 2, 15], ["ben", 5, 0, 0], ["cid", 0, 0, 0]]).seats;

    expect(shown(rankTable(byBids))).toEqual(["bot@1", "1:ann", "2:ben", "3:cid"]);
    expect(shown(rankTable(byLastRound))).toEqual(["bot@1", "1:ann", "2:ben", "3:cid"]);
  });

  it("orders bots with the same score by seat", () => {
    const seats = table(1, [
      ["ann", 20, 0, 0],
      ["bot", 50, 1, 20],
      ["ben", 10, 0, 0],
      ["bot", 50, 1, 20]
    ]).seats;

    expect(shown(rankTable(seats))).toEqual(["bot@1", "bot@3", "1:ann", "2:ben"]);
    expect(shown(rankTable([...seats].reverse()))).toEqual(["bot@1", "bot@3", "1:ann", "2:ben"]);
  });
});

describe("advancers: win and top2 stages", () => {
  const tables = [
    table(1, [["a1", 90, 0, 0], ["a2", 80, 0, 0], ["a3", 70, 0, 0], ["a4", 60, 0, 0]]),
    table(2, [["b1", 30, 0, 0], ["b2", 20, 0, 0], ["b3", 10, 0, 0], ["b4", 5, 0, 0]])
  ];

  it("win: only the table winner advances, even past a better second elsewhere", () => {
    const stage = stageWithRule("win");
    const result = advancers(stage, tables);

    expect(result.advancers).toEqual([
      { userId: "a1", stage: stage.index, tableNo: 1, place: 1 },
      { userId: "b1", stage: stage.index, tableNo: 2, place: 1 }
    ]);
    expect(result.eliminated).toEqual([
      { userId: "a2", stage: stage.index, tableNo: 1, place: 2 },
      { userId: "a3", stage: stage.index, tableNo: 1, place: 3 },
      { userId: "a4", stage: stage.index, tableNo: 1, place: 4 },
      { userId: "b2", stage: stage.index, tableNo: 2, place: 2 },
      { userId: "b3", stage: stage.index, tableNo: 2, place: 3 },
      { userId: "b4", stage: stage.index, tableNo: 2, place: 4 }
    ]);
  });

  it("top2: the two best of each table advance, the third does not", () => {
    const stage = stageWithRule("top2");
    const result = advancers(stage, tables);

    expect(result.advancers).toEqual([
      { userId: "a1", stage: stage.index, tableNo: 1, place: 1 },
      { userId: "a2", stage: stage.index, tableNo: 1, place: 2 },
      { userId: "b1", stage: stage.index, tableNo: 2, place: 1 },
      { userId: "b2", stage: stage.index, tableNo: 2, place: 2 }
    ]);
    expect(ids(result.eliminated)).toEqual(["a3", "a4", "b3", "b4"]);
    expect(result.eliminated.map((out) => out.place)).toEqual([3, 4, 3, 4]);
  });

  it("uses the tie chain for the last advancing place of a table", () => {
    const [keyWinner, keyLoser] = tiePair(1, "ann", "ben");
    const tied = [table(1, [["top", 90, 0, 0], [keyLoser, 50, 1, 10], [keyWinner, 50, 1, 10], ["low", 5, 0, 0]])];

    expect(ids(advancers(stageWithRule("top2"), tied).advancers)).toEqual(["top", keyWinner]);
    expect(advancers(stageWithRule("top2"), tied).eliminated).toContainEqual({
      userId: keyLoser,
      stage: stageWithRule("top2").index,
      tableNo: 1,
      place: 3
    });
  });

  it("gives the same result whatever order the tables and seats arrive in", () => {
    const stage = stageWithRule("top2");
    const shuffled = [...tables].reverse().map((t) => ({ ...t, seats: [...t.seats].reverse() }));

    expect(advancers(stage, shuffled)).toEqual(advancers(stage, tables));
  });
});

describe("advancers: heats", () => {
  it("9 players: three winners and the best runner-up advance; the other runners-up are out as 2nd", () => {
    const stage = heats(9);
    const result = advancers(stage, [
      table(1, [["a1", 90, 0, 0], ["a2", 40, 0, 0], ["a3", 10, 0, 0], ["bot", 5, 0, 0]]),
      table(2, [["b1", 80, 0, 0], ["b2", 60, 0, 0], ["b3", 55, 0, 0], ["bot", 5, 0, 0]]),
      table(3, [["c1", 70, 0, 0], ["c2", 50, 0, 0], ["c3", 45, 0, 0], ["bot", 5, 0, 0]])
    ]);

    expect(result.advancers).toEqual([
      { userId: "a1", stage: 0, tableNo: 1, place: 1 },
      { userId: "b1", stage: 0, tableNo: 2, place: 1 },
      { userId: "b2", stage: 0, tableNo: 2, place: 2 },
      { userId: "c1", stage: 0, tableNo: 3, place: 1 }
    ]);
    expect(result.eliminated).toEqual([
      { userId: "a2", stage: 0, tableNo: 1, place: 2 },
      { userId: "a3", stage: 0, tableNo: 1, place: 3 },
      { userId: "b3", stage: 0, tableNo: 2, place: 3 },
      { userId: "c2", stage: 0, tableNo: 3, place: 2 },
      { userId: "c3", stage: 0, tableNo: 3, place: 3 }
    ]);
  });

  it("a winner always advances, even with fewer points than a runner-up who is out", () => {
    const stage = heats(16);
    expect(stage).toMatchObject({ tables: 4, lucky: 0 });
    const result = advancers(stage, [
      table(1, [["a1", 95, 0, 0], ["a2", 90, 0, 0], ["a3", 5, 0, 0], ["a4", 0, 0, 0]]),
      table(2, [["b1", 20, 0, 0], ["b2", 15, 0, 0], ["b3", 5, 0, 0], ["b4", 0, 0, 0]]),
      table(3, [["c1", 30, 0, 0], ["c2", 15, 0, 0], ["c3", 5, 0, 0], ["c4", 0, 0, 0]]),
      table(4, [["d1", 40, 0, 0], ["d2", 15, 0, 0], ["d3", 5, 0, 0], ["d4", 0, 0, 0]])
    ]);

    expect(ids(result.advancers)).toEqual(["a1", "b1", "c1", "d1"]);
    expect(result.eliminated).toContainEqual({ userId: "a2", stage: 0, tableNo: 1, place: 2 });
  });

  it("only runners-up race: a third place never advances, whatever its points", () => {
    const stage = heats(5);
    expect(stage).toMatchObject({ tables: 2, lucky: 2 });
    const result = advancers(stage, [
      table(1, [["a1", 100, 0, 0], ["a2", 95, 0, 0], ["a3", 90, 0, 0], ["bot", 0, 0, 0]]),
      table(2, [["b1", 30, 0, 0], ["b2", 20, 0, 0], ["bot", 0, 0, 0], ["bot", 0, 0, 0]])
    ]);

    expect(ids(result.advancers)).toEqual(["a1", "a2", "b1", "b2"]);
    expect(result.eliminated).toEqual([{ userId: "a3", stage: 0, tableNo: 1, place: 3 }]);
  });

  it("a bot can outscore everyone, yet never advances and never takes a person's place", () => {
    const stage = heats(9);
    const result = advancers(stage, [
      table(1, [["bot", 120, 3, 50], ["a1", 40, 0, 0], ["a2", 35, 0, 0], ["a3", 10, 0, 0]]),
      table(2, [["b1", 80, 0, 0], ["bot", 70, 0, 0], ["b2", 30, 0, 0], ["b3", 25, 0, 0]]),
      table(3, [["c1", 70, 0, 0], ["c2", 20, 0, 0], ["c3", 15, 0, 0], ["bot", 5, 0, 0]])
    ]);

    // a1 wins table 1 behind the bot; a2 is that table's runner-up and the best one of the three.
    expect(result.advancers).toEqual([
      { userId: "a1", stage: 0, tableNo: 1, place: 1 },
      { userId: "a2", stage: 0, tableNo: 1, place: 2 },
      { userId: "b1", stage: 0, tableNo: 2, place: 1 },
      { userId: "c1", stage: 0, tableNo: 3, place: 1 }
    ]);
    expect(result.eliminated).toContainEqual({ userId: "b2", stage: 0, tableNo: 2, place: 2 });
    expect(result.eliminated).toContainEqual({ userId: "a3", stage: 0, tableNo: 1, place: 3 });
    expect(result.advancers.length + result.eliminated.length).toBe(9);
  });
});

describe("runners-up race: the same tie chain across tables", () => {
  /** Two heats tables with fixed winners; the runners-up come from the arguments. */
  function raceOf(first: readonly [number, string, ...Score], second: readonly [number, string, ...Score]) {
    const tableOf = ([tableNo, name, ...score]: readonly [number, string, ...Score]) =>
      table(tableNo, [[`w${tableNo}`, 200, 9, 90], [name, ...score], [`x${tableNo}`, 1, 0, 0], [`y${tableNo}`, 0, 0, 0]]);
    return [tableOf(first), tableOf(second)];
  }
  const order = (tables: TableResult[]): string[] => runnersUpRace(tables).map((r) => `${r.userId}@${r.tableNo}`);

  it("step 1: more points", () => {
    const [[winT, win], [loseT, lose]] = tiePairAcrossTables();
    const tables = raceOf([winT, win, 50, 3, 30], [loseT, lose, 55, 0, 5]);

    expect(order(tables)).toEqual([`${lose}@${loseT}`, `${win}@${winT}`]);
  });

  it("step 2: more exactly made bids", () => {
    const [[winT, win], [loseT, lose]] = tiePairAcrossTables();
    const tables = raceOf([winT, win, 50, 1, 30], [loseT, lose, 50, 2, 5]);

    expect(order(tables)).toEqual([`${lose}@${loseT}`, `${win}@${winT}`]);
  });

  it("step 3: more points in the last played round", () => {
    const [[winT, win], [loseT, lose]] = tiePairAcrossTables();
    const tables = raceOf([winT, win, 50, 2, 20], [loseT, lose, 50, 2, 25]);

    expect(order(tables)).toEqual([`${lose}@${loseT}`, `${win}@${winT}`]);
  });

  it("step 4: the smaller tie key", () => {
    const [[winT, win], [loseT, lose]] = tiePairAcrossTables();
    const tables = raceOf([loseT, lose, 50, 2, 25], [winT, win, 50, 2, 25]);

    expect(order(tables)).toEqual([`${win}@${winT}`, `${lose}@${loseT}`]);
    expect(order([...tables].reverse())).toEqual([`${win}@${winT}`, `${lose}@${loseT}`]);
  });

  it("decides who is above the line when runners-up are tied on everything but the key", () => {
    const [[winT, win], [loseT, lose]] = tiePairAcrossTables();
    const stage = heats(9);
    const tables = [
      ...raceOf([loseT, lose, 50, 2, 25], [winT, win, 50, 2, 25]),
      table(3, [["w3", 200, 9, 90], ["far", 10, 0, 0], ["x3", 1, 0, 0], ["bot", 0, 0, 0]])
    ];
    const result = advancers(stage, tables);

    expect(ids(result.advancers).sort()).toEqual(["w1", "w2", "w3", win].sort());
    expect(result.eliminated).toContainEqual({ userId: lose, stage: 0, tableNo: loseT, place: 2 });
  });

  it("takes the second person of each table, also when a bot sits between the two", () => {
    const tables = [
      table(1, [["a1", 90, 0, 0], ["bot", 80, 0, 0], ["a2", 30, 0, 0], ["a3", 20, 0, 0]]),
      table(2, [["b1", 90, 0, 0], ["b2", 60, 0, 0], ["bot", 50, 0, 0], ["bot", 40, 0, 0]])
    ];

    expect(runnersUpRace(tables).map((r) => [r.userId, r.tableNo, r.points])).toEqual([
      ["b2", 2, 60],
      ["a2", 1, 30]
    ]);
  });

  it("has nobody from a table where only one person sits", () => {
    const tables = [
      table(1, [["a1", 90, 0, 0], ["bot", 80, 0, 0], ["bot", 30, 0, 0], ["bot", 20, 0, 0]]),
      table(2, [["b1", 90, 0, 0], ["b2", 60, 0, 0], ["bot", 50, 0, 0], ["bot", 40, 0, 0]])
    ];

    expect(runnersUpRace(tables).map((r) => r.userId)).toEqual(["b2"]);
  });
});
