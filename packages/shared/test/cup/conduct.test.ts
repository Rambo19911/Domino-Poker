import { createSeededRng } from "@domino-poker/core/multiplayer";
import { describe, expect, it } from "vitest";

import { cup } from "../../src/index.js";
import { keyed, keyOf } from "./keys.js";

/**
 * The conductor's decisions, asked the way the server asks them: the rows of the
 * database in, what to write out. Whole cups are played through them for the
 * field sizes where the path changes shape.
 */

const SEED: cup.MasterSeed = Uint8Array.from({ length: 32 }, (_unused, index) => (index * 29 + 3) & 0xff);
const OTHER_SEED: cup.MasterSeed = Uint8Array.from({ length: 32 }, (_unused, index) => (index * 31 + 5) & 0xff);
const NOW = Date.parse("2026-12-19T08:00:00.400Z");
const GAP = cup.CUP_CONFIG.gapMs;
const FIELDS = [9, 12, 13, 16, 17, 64, 65, 100, 256];

const ids = (n: number, prefix = "u"): string[] => Array.from({ length: n }, (_unused, index) => `${prefix}${index + 1}`);
const checkedIn = (userIds: readonly string[]): cup.StartEntry[] =>
  keyed(userIds).map(({ userId, publicKey }) => ({ userId, publicKey, state: "checked_in", name: `${userId.toUpperCase()}!` }));
const registered = (userIds: readonly string[]): cup.StartEntry[] =>
  keyed(userIds).map(({ userId, publicKey }) => ({ userId, publicKey, state: "registered", name: `${userId} (late)` }));

function started(entries: readonly cup.StartEntry[], seed = SEED, now = NOW): Extract<cup.StartDecision, { kind: "run" }> {
  const decision = cup.decideStart({ seed, entries, now });
  if (decision.kind !== "run") {
    throw new Error("The cup was cancelled.");
  }
  return decision;
}

const peopleAt = (table: cup.Table): string[] => table.seats.flatMap((seat) => (seat.kind === "user" ? [seat.userId] : []));

/** The seats of drawn tables as the database gives them back, each scored by `score`. */
function seatRows(
  tables: readonly cup.Table[],
  score: (seat: cup.Seat, tableNo: number) => { points: number; exactBids?: number; lastRoundPoints?: number }
): cup.SeatRow[] {
  return tables.flatMap((table) =>
    table.seats.map((seat) => ({
      tableNo: table.tableNo,
      seat: seat.seat,
      ...(seat.kind === "user" ? { userId: seat.userId, publicKey: keyOf(seat.userId) } : { userId: null }),
      exactBids: 0,
      lastRoundPoints: 0,
      ...score(seat, table.tableNo)
    }))
  );
}

describe("decideStart: the start of a cup", () => {
  it("cancels a field of 8, and still marks who did not check in", () => {
    const entries = [...checkedIn(ids(8)), ...registered(["r1", "r2", "r3"])];

    expect(cup.decideStart({ seed: SEED, entries, now: NOW })).toEqual({
      kind: "cancel",
      noShows: ["r1", "r2", "r3"],
      reason: "below_min_field"
    });
  });

  it("cancels when nobody came at all", () => {
    expect(cup.decideStart({ seed: SEED, entries: [], now: NOW })).toEqual({ kind: "cancel", noShows: [], reason: "below_min_field" });
  });

  it("runs a field of exactly the minimum: 9 play, the two who did not check in do not", () => {
    expect(cup.CUP_CONFIG.minField).toBe(9);
    const field = ids(9);
    const decision = started([...registered(["r1"]), ...checkedIn(field), ...registered(["r2"])]);

    expect(decision.noShows).toEqual(["r1", "r2"]);
    expect(decision.players).toEqual(field.map((userId) => ({ userId, displayName: `${userId.toUpperCase()}!` })));
    expect(decision.stages).toEqual([
      { index: 0, rule: "heats", players: 9, tables: 3, lucky: 1, rounds: 7 },
      { index: 1, rule: "final", players: 4, tables: 1, lucky: 0, rounds: 40 }
    ]);
    expect(decision.draw).toEqual({ stage: 0, startsAt: NOW + 60_000, tables: cup.draw(SEED, cup.plan(9)[0]!, keyed(field)) });
    expect(decision.draw.tables.flatMap(peopleAt).sort()).toEqual([...field].sort());
  });

  it("the rounds of every stage are the plan's: 7 in the heats and rounds of, 20 in the semifinals, 40 in the final", () => {
    expect(started(checkedIn(ids(65))).stages).toEqual([
      { index: 0, rule: "heats", players: 65, tables: 17, lucky: 15, rounds: 7 },
      { index: 1, rule: "top2", players: 32, tables: 8, lucky: 0, rounds: 7 },
      { index: 2, rule: "win", players: 16, tables: 4, lucky: 0, rounds: 20 },
      { index: 3, rule: "final", players: 4, tables: 1, lucky: 0, rounds: 40 }
    ]);
    expect(started(checkedIn(ids(17))).stages.map((stage) => [stage.rule, stage.players, stage.rounds])).toEqual([
      ["heats", 17, 7],
      ["top2", 8, 20],
      ["final", 4, 40]
    ]);
  });

  it("play starts one gap after the draw, whenever the draw is made", () => {
    expect(started(checkedIn(ids(9)), SEED, NOW + 7_000).draw.startsAt).toBe(NOW + 7_000 + GAP);
  });

  it("the draw depends on the seed and not on the order the entries are read in", () => {
    const field = ids(23);
    const reversed = started(checkedIn([...field].reverse()));

    expect(reversed.draw).toEqual(started(checkedIn(field)).draw);
    expect(started(checkedIn(field), OTHER_SEED).draw.tables).not.toEqual(reversed.draw.tables);
  });

  it.each(FIELDS)("a field of %i: everyone who checked in holds exactly one seat, and bots fill less than a table", (n) => {
    const field = ids(n);
    const decision = started([...checkedIn(field), ...registered(ids(5, "late"))]);
    const tables = decision.draw.tables;
    const seated = tables.flatMap(peopleAt);

    expect(decision.stages).toEqual(cup.plan(n).map(cup.stageRow));
    expect(tables).toHaveLength(Math.ceil(n / 4));
    expect(tables.map((table) => table.tableNo)).toEqual(tables.map((_table, index) => index + 1));
    expect([...seated].sort()).toEqual([...field].sort());
    expect(new Set(seated).size).toBe(n);
    const bots = tables.flatMap((table) => table.seats).filter((seat) => seat.kind === "filler").length;
    expect(bots).toBe(tables.length * 4 - n);
    expect(bots).toBeLessThanOrEqual(3);
    expect(cup.invariantProblem(decision.stages[0]!, { kind: "stage", tables: tables.length, people: n, bots, playing: n, playingSeated: n })).toBeUndefined();
  });
});

describe("stageRow", () => {
  it("keeps the lucky places of the heats, and gives every other stage none", () => {
    expect(cup.plan(100).map(cup.stageRow)).toEqual([
      { index: 0, rule: "heats", players: 100, tables: 25, lucky: 7, rounds: 7 },
      { index: 1, rule: "top2", players: 32, tables: 8, lucky: 0, rounds: 7 },
      { index: 2, rule: "win", players: 16, tables: 4, lucky: 0, rounds: 20 },
      { index: 3, rule: "final", players: 4, tables: 1, lucky: 0, rounds: 40 }
    ]);
  });
});

describe("seatScores: what a finished match writes on its seats", () => {
  it("is in seat order, with a person's place and none for a bot", () => {
    const seats: cup.SeatResult[] = [
      { kind: "user", seat: 0, userId: "ann", points: 10, exactBids: 1, lastRoundPoints: 5, tieKey: cup.tieKey(SEED, 0, 1, keyOf("ann")) },
      { kind: "filler", seat: 1, points: 90, exactBids: 4, lastRoundPoints: -5 },
      { kind: "user", seat: 2, userId: "cid", points: 40, exactBids: 2, lastRoundPoints: 15, tieKey: cup.tieKey(SEED, 0, 1, keyOf("cid")) },
      { kind: "user", seat: 3, userId: "dan", points: -20, exactBids: 0, lastRoundPoints: 0, tieKey: cup.tieKey(SEED, 0, 1, keyOf("dan")) }
    ];

    expect(cup.seatScores(cup.rankTable(seats))).toEqual([
      { seat: 0, points: 10, exactBids: 1, lastRoundPoints: 5, place: 2 },
      { seat: 1, points: 90, exactBids: 4, lastRoundPoints: -5, place: null },
      { seat: 2, points: 40, exactBids: 2, lastRoundPoints: 15, place: 1 },
      { seat: 3, points: -20, exactBids: 0, lastRoundPoints: 0, place: 3 }
    ]);
  });
});

describe("decideStageEnd: a stage whose tables are all complete", () => {
  const nine = started(checkedIn(ids(9)));
  const [heats, final] = nine.stages as [cup.StageRow, cup.StageRow];
  /** The people of each heats table in seat order. */
  const drawn = nine.draw.tables.map(peopleAt);

  it("heats: every table's best person and the best runner-up go on; the next stage is drawn for them, one gap away", () => {
    // At every table seat 0 wins and seat 1 is second; table 2's runner-up has the most points of the three.
    const seats = seatRows(nine.draw.tables, (seat, tableNo) => ({ points: 100 - 30 * seat.seat + (seat.seat === 1 && tableNo === 2 ? 5 : 0) }));
    const through = [drawn[0]![0]!, drawn[1]![0]!, drawn[1]![1]!, drawn[2]![0]!];

    const decision = cup.decideStageEnd({ seed: SEED, stage: heats, next: final, seats, now: NOW + 500_000 });

    expect(decision).toEqual({
      kind: "advance",
      stage: 0,
      advancers: [
        { userId: drawn[0]![0], stage: 0, tableNo: 1, place: 1 },
        { userId: drawn[1]![0], stage: 0, tableNo: 2, place: 1 },
        { userId: drawn[1]![1], stage: 0, tableNo: 2, place: 2 },
        { userId: drawn[2]![0], stage: 0, tableNo: 3, place: 1 }
      ],
      eliminated: [
        { userId: drawn[0]![1], stage: 0, tableNo: 1, place: 2 },
        { userId: drawn[0]![2], stage: 0, tableNo: 1, place: 3 },
        { userId: drawn[1]![2], stage: 0, tableNo: 2, place: 3 },
        { userId: drawn[2]![1], stage: 0, tableNo: 3, place: 2 },
        { userId: drawn[2]![2], stage: 0, tableNo: 3, place: 3 }
      ],
      draw: { stage: 1, startsAt: NOW + 500_000 + GAP, tables: cup.draw(SEED, final, keyed(through)) }
    });
  });

  it("the rows may come in any order", () => {
    const seats = seatRows(nine.draw.tables, (seat, tableNo) => ({ points: 7 * tableNo - 3 * seat.seat }));
    const input = { seed: SEED, stage: heats, next: final, now: NOW };

    expect(cup.decideStageEnd({ ...input, seats: [...seats].reverse() })).toEqual(cup.decideStageEnd({ ...input, seats }));
  });

  it("a bot with the most points at its table does not go on, and holds no place", () => {
    const seats = seatRows(nine.draw.tables, (seat) => ({ points: seat.kind === "filler" ? 500 : 10 - seat.seat }));

    const decision = cup.decideStageEnd({ seed: SEED, stage: heats, next: final, seats, now: NOW });

    if (decision.kind !== "advance") throw new Error("not an advance");
    expect(decision.advancers).toHaveLength(4);
    expect([...decision.advancers, ...decision.eliminated].map((standing) => standing.userId).sort()).toEqual(ids(9).sort());
    expect(decision.advancers.filter((standing) => standing.place === 1).map((standing) => standing.userId)).toEqual(drawn.map((people) => people[0]));
    expect(decision.draw.tables.flatMap((table) => table.seats).every((seat) => seat.kind === "user")).toBe(true);
  });

  it("a tie for a table's first place goes to more exact bids, then more points in the last round, then the smaller tie key", () => {
    const [a, b, c] = drawn[0] as [string, string, string];
    const lot = [a, b].sort((x, y) => (cup.tieKey(SEED, 0, 1, keyOf(x)) < cup.tieKey(SEED, 0, 1, keyOf(y)) ? -1 : 1))[0]!;
    const winnerOfTable1 = (score: (userId: string) => { points: number; exactBids?: number; lastRoundPoints?: number }): string => {
      const seats = seatRows(nine.draw.tables, (seat, tableNo) =>
        seat.kind === "user" && tableNo === 1 ? score(seat.userId) : { points: seat.seat === 0 ? 20 : 0 }
      );
      const decision = cup.decideStageEnd({ seed: SEED, stage: heats, next: final, seats, now: NOW });
      if (decision.kind !== "advance") throw new Error("not an advance");
      return decision.advancers.find((standing) => standing.tableNo === 1 && standing.place === 1)!.userId;
    };

    expect(winnerOfTable1((userId) => ({ points: userId === c ? 51 : 50 }))).toBe(c);
    expect(winnerOfTable1((userId) => ({ points: 50, exactBids: userId === b ? 3 : 2 }))).toBe(b);
    expect(winnerOfTable1((userId) => ({ points: 50, exactBids: 2, lastRoundPoints: userId === a ? 15 : 10 }))).toBe(a);
    expect(winnerOfTable1((userId) => ({ points: userId === c ? 49 : 50 }))).toBe(lot);
    // The key is the cup's: another seed may draw the other way, and the stage and table are part of it.
    expect(cup.tieKey(SEED, 0, 1, keyOf(a))).not.toBe(cup.tieKey(SEED, 1, 1, keyOf(a)));
  });

  it("a tie between runners-up for the last lucky place goes to the smaller tie key of their own tables", () => {
    // Every table: seat 0 wins with 90, seats 1 and 2 follow with 60 and 30: three runners-up level on everything.
    const seats = seatRows(nine.draw.tables, (seat) => ({ points: 90 - 30 * seat.seat, exactBids: 2, lastRoundPoints: 5 }));
    const runnersUp = drawn.map((people, index) => ({ userId: people[1]!, key: cup.tieKey(SEED, 0, index + 1, keyOf(people[1]!)) }));
    const lucky = [...runnersUp].sort((x, y) => (x.key < y.key ? -1 : 1))[0]!.userId;

    const decision = cup.decideStageEnd({ seed: SEED, stage: heats, next: final, seats, now: NOW });

    if (decision.kind !== "advance") throw new Error("not an advance");
    expect(decision.advancers.filter((standing) => standing.place === 2).map((standing) => standing.userId)).toEqual([lucky]);
    expect(decision.eliminated.filter((standing) => standing.place === 2)).toHaveLength(2);
  });

  it.each<["top2" | "win", number]>([
    ["top2", 2],
    ["win", 1]
  ])("a %s stage sends on %i from every table", (rule, fromEach) => {
    const stage: cup.StageRow = { index: 1, rule, players: 16, tables: 4, lucky: 0, rounds: 20 };
    const next: cup.StageRow = { index: 2, rule: "final", players: 4 * fromEach, tables: fromEach, lucky: 0, rounds: 40 };
    const tables = cup.draw(SEED, stage, keyed(ids(16)));
    const seats = seatRows(tables, (seat) => ({ points: 10 * seat.seat }));

    const decision = cup.decideStageEnd({ seed: SEED, stage, next, seats, now: NOW });

    if (decision.kind !== "advance") throw new Error("not an advance");
    const best = tables.flatMap((table) => [3, 2].slice(0, fromEach).map((seat) => peopleAt(table)[seat]!));
    expect(decision.advancers.map((standing) => standing.userId)).toEqual(best);
    expect(decision.advancers.every((standing) => standing.stage === 1 && standing.place <= fromEach)).toBe(true);
    expect(decision.eliminated).toHaveLength(16 - 4 * fromEach);
    expect(decision.draw.stage).toBe(2);
    expect(decision.draw.tables.flatMap(peopleAt).sort()).toEqual([...best].sort());
  });

  it("the final gives its four people the places 1 to 4, and draws nothing", () => {
    const [table] = cup.draw(SEED, final, keyed(["ann", "ben", "cid", "dan"]));
    const order = peopleAt(table!);
    const seats = seatRows([table!], (seat) => ({ points: [30, 80, -10, 55][seat.seat]! }));

    expect(cup.decideStageEnd({ seed: SEED, stage: final, next: undefined, seats, now: NOW })).toEqual({
      kind: "finish",
      stage: 1,
      places: [
        { userId: order[1], place: 1 },
        { userId: order[3], place: 2 },
        { userId: order[0], place: 3 },
        { userId: order[2], place: 4 }
      ]
    });
  });

  it("a final that is level on everything is placed by the tie keys of the final's own table", () => {
    const [table] = cup.draw(SEED, final, keyed(["ann", "ben", "cid", "dan"]));
    const seats = seatRows([table!], () => ({ points: 40, exactBids: 3, lastRoundPoints: 5 }));
    const byKey = ["ann", "ben", "cid", "dan"].sort((x, y) => (cup.tieKey(SEED, 1, 1, keyOf(x)) < cup.tieKey(SEED, 1, 1, keyOf(y)) ? -1 : 1));

    const decision = cup.decideStageEnd({ seed: SEED, stage: final, next: undefined, seats, now: NOW });

    expect(decision).toEqual({ kind: "finish", stage: 1, places: byKey.map((userId, index) => ({ userId, place: index + 1 })) });
  });

  it("a bot in a final holds no place: three people take the places 1 to 3", () => {
    const stage = cup.stageRow(cup.plan(3)[0]!);
    const [table] = cup.draw(SEED, stage, keyed(["ann", "ben", "cid"]));
    const seats = seatRows([table!], (seat) => ({ points: seat.kind === "filler" ? 999 : 10 * seat.seat }));

    const decision = cup.decideStageEnd({ seed: SEED, stage, next: undefined, seats, now: NOW });

    expect(decision.kind === "finish" && decision.places.map((entry) => entry.place)).toEqual([1, 2, 3]);
  });

  it("refuses a stage that is not the final and has no stage after it", () => {
    const seats = seatRows(nine.draw.tables, () => ({ points: 0 }));

    expect(() => cup.decideStageEnd({ seed: SEED, stage: heats, next: undefined, seats, now: NOW })).toThrow(/Stage 0 is not the final/);
  });
});

describe.each(FIELDS)("a whole cup of %i through the conductor's decisions, with ties everywhere", (n) => {
  it("every stage has the planned numbers, nobody is lost or seated twice, and four finalists take the places 1 to 4", () => {
    const random = createSeededRng(`conduct:${n}`);
    // Coarse scores: most places at most tables are decided by a later step of the chain, often the tie key.
    const coarse = (): { points: number; exactBids: number; lastRoundPoints: number } => ({
      points: 5 * Math.floor(random() * 3),
      exactBids: Math.floor(random() * 2),
      lastRoundPoints: 5 * Math.floor(random() * 2)
    });
    const start = started(checkedIn(ids(n)));
    const out = new Map<string, number>();
    let seatedNow = start.draw;
    let now = NOW;

    for (const stage of start.stages) {
      const people = seatedNow.tables.flatMap(peopleAt);
      expect(seatedNow.stage).toBe(stage.index);
      expect(seatedNow.tables).toHaveLength(stage.tables);
      expect(people).toHaveLength(stage.players);
      expect(new Set(people).size).toBe(stage.players);
      expect(people.filter((userId) => out.has(userId))).toEqual([]);
      const seats = seatRows(seatedNow.tables, coarse);
      now += 600_000;
      const decision = cup.decideStageEnd({ seed: SEED, stage, next: start.stages[stage.index + 1], seats, now });
      if (decision.kind === "finish") {
        expect(stage.index).toBe(start.stages.length - 1);
        expect(decision.places.map((entry) => entry.place)).toEqual([1, 2, 3, 4]);
        expect(decision.places.map((entry) => entry.userId).sort()).toEqual([...people].sort());
        expect(cup.invariantProblem(stage, { kind: "finished", playing: 0, places: decision.places.map((entry) => entry.place) })).toBeUndefined();
        expect(out.size).toBe(n - 4);
        return;
      }
      const next = start.stages[stage.index + 1]!;
      expect(decision.advancers).toHaveLength(next.players);
      expect(decision.advancers.length + decision.eliminated.length).toBe(stage.players);
      expect(decision.draw.startsAt).toBe(now + GAP);
      decision.eliminated.forEach((standing) => out.set(standing.userId, standing.stage));
      // What the database would count after the transition fits the stage the cup has come to.
      const bots = decision.draw.tables.flatMap((table) => table.seats).filter((seat) => seat.kind === "filler").length;
      expect(
        cup.invariantProblem(next, {
          kind: "stage",
          tables: decision.draw.tables.length,
          people: decision.draw.tables.flatMap(peopleAt).length,
          bots,
          playing: n - out.size,
          playingSeated: n - out.size,
          advanced: decision.advancers.length
        })
      ).toBeUndefined();
      seatedNow = decision.draw;
    }
    throw new Error("The cup had no final.");
  });
});

describe("invariantProblem: numbers that must match before a cup goes on", () => {
  const heats: cup.StageRow = { index: 0, rule: "heats", players: 13, tables: 4, lucky: 0, rounds: 7 };
  const later: cup.StageRow = { index: 1, rule: "win", players: 16, tables: 4, lucky: 0, rounds: 20 };
  const final: cup.StageRow = { index: 2, rule: "final", players: 4, tables: 1, lucky: 0, rounds: 40 };
  const fits = { kind: "stage", tables: 4, people: 13, bots: 3, playing: 13, playingSeated: 13 } as const;
  const fitsLater = { kind: "stage", tables: 4, people: 16, bots: 0, playing: 16, playingSeated: 16, advanced: 16 } as const;

  it("finds nothing when the rows fit the stage", () => {
    expect(cup.invariantProblem(heats, fits)).toBeUndefined();
    expect(cup.invariantProblem(later, fitsLater)).toBeUndefined();
  });

  it.each<[string, cup.StageRow, cup.CupCounts, string]>([
    ["a table too few", heats, { ...fits, tables: 3 }, "3 tables, the stage has 4"],
    ["a table too many", heats, { ...fits, tables: 5 }, "5 tables, the stage has 4"],
    ["a person missing from the seats", heats, { ...fits, people: 12 }, "12 people seated, the stage has 13"],
    ["a person too many in the seats", heats, { ...fits, people: 14 }, "14 people seated, the stage has 13"],
    ["a seat left without a bot", heats, { ...fits, bots: 2 }, "2 bots seated, the stage leaves 3 seats"],
    ["a bot after the heats", { ...later, players: 15 }, { ...fitsLater, people: 15, bots: 1, playing: 15, playingSeated: 15, advanced: 15 }, "1 bots in stage 1"],
    ["a whole table of bots", { ...heats, players: 12 }, { ...fits, people: 12, bots: 4, playing: 12, playingSeated: 12 }, "4 bots in stage 0"],
    ["an entry that plays without being in the stage", heats, { ...fits, playing: 14 }, "14 entries play, the stage has 13"],
    ["an entry that was lost", heats, { ...fits, playing: 12 }, "12 entries play, the stage has 13"],
    ["a playing entry without a seat", heats, { ...fits, playingSeated: 12 }, "12 of 13 playing entries hold a seat of the stage"],
    ["fewer sent on than the stage seats", later, { ...fitsLater, advanced: 15 }, "15 advanced, the stage has 16"],
    ["more sent on than the stage seats", later, { ...fitsLater, advanced: 17 }, "17 advanced, the stage has 16"]
  ])("finds %s", (_what, stage, counts, problem) => {
    expect(cup.invariantProblem(stage, counts)).toBe(problem);
  });

  it("three bots in the heats are allowed, and no check of who advanced is made for the first stage", () => {
    expect(cup.invariantProblem(heats, { ...fits, bots: 3 })).toBeUndefined();
    expect(cup.invariantProblem(heats, { ...fits, advanced: 13 })).toBeUndefined();
    expect(cup.invariantProblem(heats, { ...fits, advanced: 12 })).toBe("12 advanced, the stage has 13");
  });

  it("a finished cup: nobody plays, and the finalists hold each place once", () => {
    expect(cup.invariantProblem(final, { kind: "finished", playing: 0, places: [3, 1, 4, 2] })).toBeUndefined();
    expect(cup.invariantProblem(final, { kind: "finished", playing: 1, places: [1, 2, 3, 4] })).toBe("1 entries still play in a finished cup");
    expect(cup.invariantProblem(final, { kind: "finished", playing: 0, places: [1, 2, 2, 4] })).toBe("the finalists hold places 1,2,2,4, not 1,2,3,4");
    expect(cup.invariantProblem(final, { kind: "finished", playing: 0, places: [1, 2, 3] })).toBe("the finalists hold places 1,2,3, not 1,2,3,4");
    expect(cup.invariantProblem({ ...final, players: 3 }, { kind: "finished", playing: 0, places: [2, 1, 3] })).toBeUndefined();
    // Places are compared as numbers: 10 comes after 9.
    const eleven = Array.from({ length: 11 }, (_unused, index) => 11 - index);
    expect(cup.invariantProblem({ ...final, players: 11 }, { kind: "finished", playing: 0, places: eleven })).toBeUndefined();
  });
});
