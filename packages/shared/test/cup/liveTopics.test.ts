import { describe, expect, it } from "vitest";

import { CUP_CONFIG } from "../../src/cup/config.js";
import { donationAmount } from "../../src/cup/donation.js";
import type { SeatNo } from "../../src/cup/draw.js";
import { newCup, type Cup } from "../../src/cup/lifecycle.js";
import { RACE_BELOW_CUT } from "../../src/cup/live.js";
import {
  liveTopics,
  meTopic,
  type AccountFacts,
  type LiveFacts,
  type PlayedFacts,
  type SeatFact,
  type TableFact,
  type TableNow
} from "../../src/cup/liveTopics.js";
import { plan } from "../../src/cup/plan.js";
import { cupView, type OverCup } from "../../src/cup/view.js";
import { keyOf } from "./keys.js";

const WEDNESDAY = Date.parse("2026-12-16T12:00:00Z");
const START = Date.parse("2026-12-19T08:00:00Z");
const NOW = START + 10 * 60_000;
const RUNNING: Cup = { ...newCup(WEDNESDAY), state: "running", rev: 3, seedCommitment: "c0ffee" };
const ids = Array.from({ length: 10 }, (_unused, index) => `u${index + 1}`);

/** Ten people: three heats tables, one runner-up goes through. Table 1 is done, table 2 plays, table 3 waits with two bots. */
type FlatSeat = SeatFact & {
  readonly stage: number;
  readonly tableNo: number;
  readonly seat: SeatNo;
};

/** The rows as a test writes them: tables and seats apart. */
interface Flat extends Omit<PlayedFacts, "tables"> {
  readonly tables: readonly Omit<TableFact, "seats">[];
  readonly seats: readonly FlatSeat[];
}

function seat(stage: number, tableNo: number, seatNo: SeatNo, userId: string | null, rest: Partial<Omit<SeatFact, "userId">> = {}): FlatSeat {
  const person = userId === null ? { userId } : { userId, publicKey: keyOf(userId) };
  return { stage, tableNo, seat: seatNo, ...person, points: 0, exactBids: 0, lastRoundPoints: 0, place: null, advanced: null, ...rest };
}

function played(flat: Flat): PlayedFacts {
  const { seats, ...rest } = flat;
  return {
    ...rest,
    tables: flat.tables.map((table) => {
      const at = (seatNo: SeatNo): SeatFact => {
        const row = seats.find((candidate) => candidate.stage === table.stage && candidate.tableNo === table.tableNo && candidate.seat === seatNo);
        if (row === undefined) throw new Error("a seat is missing");
        return row;
      };
      return { ...table, seats: [at(0), at(1), at(2), at(3)] };
    })
  };
}

const BASE: Flat = {
  cupId: RUNNING.id,
  state: "running",
  stages: [
    // `cup:short` made the heats one round long: the plan says seven.
    { index: 0, rule: "heats", players: 10, tables: 3, lucky: 1, rounds: 1, state: "running", startsAt: START + 60_000 },
    { index: 1, rule: "final", players: 4, tables: 1, lucky: 0, rounds: 40, state: "pending", startsAt: null }
  ],
  tables: [
    { stage: 0, tableNo: 1, state: "complete", round: 1 },
    { stage: 0, tableNo: 2, state: "running", round: 0 },
    { stage: 0, tableNo: 3, state: "seated", round: 0 }
  ],
  seats: [
    seat(0, 1, 0, "u1", { points: 50, place: 1, exactBids: 1 }),
    seat(0, 1, 1, "u2", { points: 40, place: 2 }),
    seat(0, 1, 2, "u3", { points: 30, place: 3 }),
    seat(0, 1, 3, "u4", { points: 20, place: 4 }),
    seat(0, 2, 0, "u5"),
    seat(0, 2, 1, "u6"),
    seat(0, 2, 2, "u7"),
    seat(0, 2, 3, "u8"),
    seat(0, 3, 0, "u9"),
    seat(0, 3, 1, "u10"),
    seat(0, 3, 2, null),
    seat(0, 3, 3, null)
  ],
  players: ids.map((userId) => ({ userId, name: `Name of ${userId}`, avatar: userId === "u3" ? `custom:${userId}:77` : "avatar-02", state: "playing" as const }))
};
const PLAYED = played(BASE);

const TABLE_2_NOW: TableNow = {
  stage: 0,
  tableNo: 2,
  moment: "play",
  round: 1,
  watchers: 5,
  seats: [
    { points: 10, control: "player", presence: "online" },
    { points: 30, control: "autopilot", presence: "online" },
    { points: 20, control: "player", presence: "offline" },
    { points: 0, control: "player", presence: "online" }
  ]
};

function facts(input: Partial<LiveFacts> = {}): LiveFacts {
  return { now: NOW, current: RUNNING, field: { entries: 12, checkedIn: 10 }, last: undefined, played: PLAYED, live: [TABLE_2_NOW], ...input };
}

const IN_PLAY: AccountFacts = { entry: { attempt: 1, state: "playing" }, balance: 5_000, standing: { kind: "playing", stage: 0, tableNo: 2 }, last: undefined };

describe("summary", () => {
  it("tells the stages with the rounds and tables the cup has, not those of the plan", () => {
    const { summary } = liveTopics(facts());
    expect(plan(10)[0]!.rounds).toBe(CUP_CONFIG.roundsByStage.heats);
    expect(summary.played).toEqual({
      cupId: RUNNING.id,
      state: "running",
      current: 0,
      stillIn: 10,
      stages: [
        { index: 0, rule: "heats", name: "heats", players: 10, tables: 3, rounds: 1, lucky: 1, bots: 2, state: "running", startsAt: START + 60_000, tablesDone: 1 },
        { index: 1, rule: "final", name: "final", players: 4, tables: 1, rounds: 40, bots: 0, state: "pending", startsAt: null, tablesDone: 0 }
      ]
    });
  });

  it("tells as current the stage that runs: the final once the heats are over, none before the first or after the last", () => {
    const at = (heats: "pending" | "running" | "complete", final: "pending" | "running" | "complete"): number | null | undefined => {
      const stages = [{ ...BASE.stages[0]!, state: heats }, { ...BASE.stages[1]!, state: final }];
      return liveTopics(facts({ played: played({ ...BASE, stages }), live: [] })).summary.played?.current;
    };
    expect(at("complete", "running")).toBe(1);
    expect(at("complete", "complete")).toBeNull();
    expect(at("pending", "pending")).toBeNull();
  });

  it("counts as still in only who has not been sent out", () => {
    const players = PLAYED.players.map((player) => (player.userId === "u3" || player.userId === "u4" ? { ...player, state: "eliminated" as const } : player));
    expect(liveTopics(facts({ played: { ...PLAYED, players } })).summary.played?.stillIn).toBe(8);
  });

  it("tells the last cup that is over as the lobby's view does", () => {
    const last: OverCup = {
      id: "cup-2026-W50",
      localStart: "2026-12-12T10:00",
      timeZone: "Europe/Riga",
      startsAt: START - 7 * 24 * 3_600_000,
      entryFee: 20_000,
      guarantee: 200_000,
      field: { entries: 9, checkedIn: 9 },
      state: "paid",
      seedCommitment: "aa",
      seed: "bb",
      places: [{ place: 1, publicKey: keyOf("p1"), name: "Zed", prize: 220_000 }]
    };
    const { summary } = liveTopics(facts({ last }));
    expect(summary.last).toEqual(cupView({ cup: RUNNING, field: { entries: 12, checkedIn: 10 }, now: NOW, last }).last);
    expect(summary.last).toMatchObject({ id: "cup-2026-W50", state: "paid" });
  });

  it("tells the current cup as the lobby's view does, with no played cup before a draw", () => {
    const open = { ...RUNNING, state: "registration" as const };
    const { summary } = liveTopics(facts({ current: open, played: undefined, live: [] }));
    expect(summary.cup).toEqual(cupView({ cup: open, field: { entries: 12, checkedIn: 10 }, now: NOW }).cup);
    expect(summary.last).toBeNull();
    expect(summary.played).toBeNull();
  });

  it("names a knockout stage as the plan does", () => {
    const stages = [
      { index: 0, rule: "heats" as const, players: 120, tables: 30, lucky: 2, rounds: 7, state: "complete" as const, startsAt: 1 },
      { index: 1, rule: "top2" as const, players: 32, tables: 8, lucky: 0, rounds: 7, state: "running" as const, startsAt: 2 },
      { index: 2, rule: "win" as const, players: 16, tables: 4, lucky: 0, rounds: 20, state: "pending" as const, startsAt: null }
    ];
    const names = liveTopics(facts({ played: played({ ...BASE, stages, tables: [], seats: [] }), live: [] })).summary.played?.stages.map((stage) => stage.name);
    expect(names).toEqual(plan(120).slice(0, 3).map((stage) => stage.name));
  });
});

describe("stage", () => {
  it("lists every table with its seats, the live points over the written ones, and never more", () => {
    const stage = liveTopics(facts()).stages[0];
    expect(stage?.players[2]).toEqual({ u: keyOf("u3"), n: "Name of u3", a: "custom:u3:77" });
    expect(stage?.tables).toEqual([
      {
        no: 1,
        st: "done",
        r: 1,
        w: 0,
        s: [
          { p: 0, pts: 50, pl: 1, exactBids: 1, lastRoundPoints: 0, f: "through" },
          { p: 1, pts: 40, pl: 2, exactBids: 0, lastRoundPoints: 0, f: "race" },
          { p: 2, pts: 30, pl: 3, exactBids: 0, lastRoundPoints: 0, f: "out" },
          { p: 3, pts: 20, pl: 4, exactBids: 0, lastRoundPoints: 0, f: "out" }
        ]
      },
      {
        no: 2,
        st: "play",
        r: 1,
        w: 5,
        s: [
          { p: 4, pts: 10 },
          { p: 5, pts: 30, ap: true },
          { p: 6, pts: 20, off: true },
          { p: 7, pts: 0 }
        ]
      },
      {
        no: 3,
        st: "wait",
        r: 0,
        w: 0,
        s: [
          { p: 8, pts: 0 },
          { p: 9, pts: 0 },
          { p: null, pts: 0 },
          { p: null, pts: 0 }
        ]
      }
    ]);
  });

  it("tells what a tie is broken by at a table that is done, and nothing of it while the table plays", () => {
    const seats = BASE.seats.map((row) => ({ ...row, exactBids: row.seat + 1, lastRoundPoints: 10 * row.seat }));
    const [done, playing] = liveTopics(facts({ played: played({ ...BASE, seats }) })).stages[0]!.tables;
    expect(done?.s.map((row) => (row.p === null ? null : [row.exactBids, row.lastRoundPoints]))).toEqual([
      [1, 0],
      [2, 10],
      [3, 20],
      [4, 30]
    ]);
    expect(JSON.stringify(playing)).not.toMatch(/exactBids|lastRoundPoints/u);
  });

  it("shows a table the rows say is running as playing, though it is not live here", () => {
    expect(liveTopics(facts({ live: [] })).stages[0]?.tables[1]?.st).toBe("play");
  });

  it("tells a table that is done as its rows say, whatever a live view still shows of it", () => {
    const over: TableNow = { ...TABLE_2_NOW, tableNo: 1, moment: "over", watchers: 3 };
    const stage = liveTopics(facts({ live: [over] })).stages[0];
    expect(stage?.tables[0]).toMatchObject({ st: "done", r: 1, w: 0, s: [{ pts: 50, pl: 1 }, { pts: 40 }, { pts: 30 }, { pts: 20 }] });
  });

  it("marks a table that is paused while the server cannot save it, and says nothing of one rebuilt after a restart", () => {
    const tables = liveTopics(facts({ live: [{ ...TABLE_2_NOW, paused: true }] })).stages[0]?.tables;
    expect(tables?.map((table) => table.paused)).toEqual([undefined, true, undefined]);
    expect(Object.keys(liveTopics(facts()).stages[0]!.tables[1]!)).toEqual(["no", "st", "r", "w", "s"]);
  });

  it("shows a live table in its countdown as waiting", () => {
    const stage = liveTopics(facts({ live: [{ ...TABLE_2_NOW, moment: "countdown", round: 0 }] })).stages[0];
    expect(stage?.tables[1]?.st).toBe("wait");
  });

  it("takes who goes on from the rows once the stage is over", () => {
    const seats = BASE.seats.map((row) => (row.userId === "u2" ? { ...row, advanced: false } : row.userId === "u1" ? { ...row, advanced: true } : row));
    const stage = liveTopics(facts({ played: played({ ...BASE, seats }) })).stages[0];
    expect(stage?.tables[0]?.s.map((row) => (row.p === null ? null : row.f))).toEqual(["through", "out", "out", "out"]);
  });

  it("sends a runner-up of the heats out when no runner-up goes through, and gives the final its places alone", () => {
    const noLucky = played({ ...BASE, stages: [{ ...BASE.stages[0]!, lucky: 0 }, BASE.stages[1]!] });
    expect(liveTopics(facts({ played: noLucky })).stages[0]?.tables[0]?.s[1]).toMatchObject({ p: 1, pts: 40, pl: 2, f: "out" });
    const final = played({
      ...BASE,
      tables: [{ stage: 1, tableNo: 1, state: "complete" as const, round: 40 }],
      seats: ["u1", "u2", "u6", "u9"].map((userId, index) => seat(1, 1, index as SeatNo, userId, { points: 100 - index, place: index + 1 }))
    });
    expect(liveTopics(facts({ played: final, live: [] })).stages[1]?.tables[0]?.s.map((row) => (row.p === null ? null : [row.pl, row.f]))).toEqual([
      [1, undefined],
      [2, undefined],
      [3, undefined],
      [4, undefined]
    ]);
  });

  it("knows the stages of the knockout by their rule", () => {
    const top2 = played({ ...BASE, stages: [{ ...BASE.stages[0]!, rule: "top2" as const, lucky: 0 }] });
    expect(liveTopics(facts({ played: top2 })).stages[0]?.tables[0]?.s.map((row) => (row.p === null ? null : row.f))).toEqual(["through", "through", "out", "out"]);
    const win = played({ ...BASE, stages: [{ ...BASE.stages[0]!, rule: "win" as const, lucky: 0 }] });
    expect(liveTopics(facts({ played: win })).stages[0]?.tables[0]?.s.map((row) => (row.p === null ? null : row.f))).toEqual(["through", "out", "out", "out"]);
  });

  it("has no topic for a stage that is not drawn, and none at all before a draw", () => {
    expect(liveTopics(facts()).stages[1]).toBeNull();
    expect(liveTopics(facts({ played: undefined })).stages).toEqual([]);
  });
});

describe("race", () => {
  it("ranks the second person of every heats table, a live table by its points so far", () => {
    const { race } = liveTopics(facts());
    expect(race).toEqual({
      cupId: RUNNING.id,
      lucky: 1,
      tables: 3,
      tablesDone: 1,
      final: false,
      rows: [
        { u: keyOf("u2"), n: "Name of u2", a: "avatar-02", t: 1, pts: 40, live: false },
        { u: keyOf("u7"), n: "Name of u7", a: "avatar-02", t: 2, pts: 20, live: true },
        { u: keyOf("u10"), n: "Name of u10", a: "avatar-02", t: 3, pts: 0, live: true }
      ]
    });
  });

  it("breaks a tie as the cup does, as far as the rows tell: exact bids, then the last round", () => {
    const seats = BASE.seats.map((row) =>
      row.userId === "u2" ? { ...row, points: 20, exactBids: 0, lastRoundPoints: 9 } : row.userId === "u7" ? { ...row, points: 20, place: 2, exactBids: 2 } : row
    );
    const tables = BASE.tables.map((row) => (row.tableNo === 2 ? { ...row, state: "complete" as const } : row));
    const rows = liveTopics(facts({ played: played({ ...BASE, seats, tables }), live: [] })).race?.rows.map((row) => row.u);
    expect(rows?.slice(0, 2)).toEqual([keyOf("u7"), keyOf("u2")]);
    // Table 1's u2 comes first by table: the last round puts u7 before it.
    const lastRound = seats.map((row) => (row.userId === "u7" ? { ...row, exactBids: 0, lastRoundPoints: 12 } : row));
    expect(liveTopics(facts({ played: played({ ...BASE, seats: lastRound, tables }), live: [] })).race?.rows.slice(0, 2).map((row) => row.u)).toEqual([keyOf("u7"), keyOf("u2")]);
  });

  it("keeps runners-up the rows cannot tell apart in table order", () => {
    const seats = BASE.seats.map((row) => (row.userId === "u2" ? { ...row, points: 20 } : row.userId === "u7" ? { ...row, points: 20, place: 2 } : row));
    const tables = BASE.tables.map((row) => (row.tableNo === 2 ? { ...row, state: "complete" as const } : row));
    const rows = liveTopics(facts({ played: played({ ...BASE, seats, tables }), live: [] })).race?.rows.map((row) => row.u);
    expect(rows?.slice(0, 2)).toEqual([keyOf("u2"), keyOf("u7")]);
  });

  it("puts who went through first once the heats are over", () => {
    const stages = [{ ...BASE.stages[0]!, state: "complete" as const }, BASE.stages[1]!];
    const seats = BASE.seats.map((row) => (row.userId === "u10" ? { ...row, advanced: true } : row.userId === "u2" ? { ...row, advanced: false } : row));
    const race = liveTopics(facts({ played: played({ ...BASE, stages, seats }) })).race;
    expect(race?.final).toBe(true);
    expect(race?.rows[0]?.u).toBe(keyOf("u10"));
  });

  it("shows the first `lucky + 10` runners-up", () => {
    const tables = 30;
    const seats = Array.from({ length: tables }, (_unused, table) =>
      [0, 1, 2, 3].map((index) => seat(0, table + 1, index as SeatNo, `t${table + 1}s${index}`, { points: 100 - index * 10 - table }))
    ).flat();
    const players = seats.map((row) => ({ userId: row.userId!, name: row.userId!, avatar: "avatar-01", state: "playing" as const }));
    const many = played({
      ...BASE,
      stages: [{ ...BASE.stages[0]!, tables, players: tables * 4, lucky: 2 }],
      tables: Array.from({ length: tables }, (_unused, table) => ({ stage: 0, tableNo: table + 1, state: "running" as const, round: 1 })),
      seats,
      players
    });
    const race = liveTopics(facts({ played: many, live: [] })).race;
    expect(race?.rows).toHaveLength(2 + RACE_BELOW_CUT);
    expect(race?.rows[0]).toMatchObject({ u: keyOf("t1s1"), pts: 90 });
  });

  it("is not there without a race: the heats send no runner-up on", () => {
    const stages = [{ ...BASE.stages[0]!, lucky: 0 }, BASE.stages[1]!];
    expect(liveTopics(facts({ played: played({ ...BASE, stages }) })).race).toBeNull();
    expect(liveTopics(facts({ played: undefined })).race).toBeNull();
  });
});

describe("a paid cup whose people deleted their accounts", () => {
  const GONE = { gone: true, userId: null } as const;
  const heats = (tableNo: number, people: number, runnerUpThrough: boolean): TableFact => {
    const at = (seatNo: SeatNo): SeatFact =>
      seatNo < people
        ? seat(0, tableNo, seatNo, `t${tableNo}s${seatNo}`, { points: 50 - 10 * seatNo - tableNo, place: seatNo + 1, advanced: seatNo === 0 || (seatNo === 1 && runnerUpThrough) })
        : seat(0, tableNo, seatNo, null, { points: 5, advanced: false });
    return { stage: 0, tableNo, state: "complete", round: 7, seats: [at(0), at(1), at(2), at(3)] };
  };
  const TABLES = [heats(1, 4, true), heats(2, 4, true), heats(3, 3, false), heats(4, 3, false)];
  /** Four tables of heats, the runners-up of tables 1 and 2 through; `gone`: "table/seat" of who is not there any more. */
  const paid = (...gone: readonly string[]): PlayedFacts => ({
    cupId: RUNNING.id,
    state: "paid",
    stages: [{ index: 0, rule: "heats", players: 14, tables: 4, lucky: 2, rounds: 7, state: "complete", startsAt: START }],
    tables: TABLES.map((table) => {
      const at = (seatNo: SeatNo) => (gone.includes(`${table.tableNo}/${seatNo}`) ? GONE : table.seats[seatNo]);
      return { ...table, seats: [at(0), at(1), at(2), at(3)] };
    }),
    players: []
  });
  const topicsOf = (...gone: readonly string[]) => liveTopics(facts({ current: { ...RUNNING, id: "cup-2026-W52", state: "registration" }, played: paid(...gone), live: [] }));
  const raceOf = (...gone: readonly string[]) => topicsOf(...gone).race?.rows.map((row) => ("gone" in row ? row.n : row.t));

  it("keeps their seats, as neither a bot's nor anyone's, in the places nobody left holds", () => {
    const [first, , third] = topicsOf("1/0", "1/2", "3/2").stages[0]!.tables;
    expect(first!.s).toEqual([
      { p: null, pts: 0, gone: true, pl: 1 },
      expect.objectContaining({ p: 0, pl: 2 }),
      { p: null, pts: 0, gone: true, pl: 3 },
      expect.objectContaining({ p: 1, pl: 4 })
    ]);
    expect(third!.s.slice(2)).toEqual([{ p: null, pts: 0, gone: true, pl: 3 }, { p: null, pts: 5 }]);
  });

  it("keeps the runners-up who are gone on their side of the race's cut", () => {
    expect(raceOf()).toEqual([1, 2, 3, 4]);
    expect(raceOf("1/1")).toEqual([2, "—", 3, 4]);
    expect(raceOf("3/1")).toEqual([1, 2, 4, "—"]);
    expect(raceOf("1/1", "2/1", "4/1")).toEqual(["—", "—", 3, "—"]);
    // The third of a table was no runner-up.
    expect(raceOf("1/2")).toEqual([1, 2, 3, 4]);
    expect(topicsOf("1/1").race!.rows[1]).toEqual({ gone: true, u: "", n: "—", a: "", t: 0, pts: 0, live: false });
  });
});

describe("me", () => {
  it("tells the account its status, its entry and its seat, with who moves for it and its place in the race", () => {
    const topics = liveTopics(facts());
    const me = meTopic(facts(), topics, "u7", IN_PLAY);
    expect(me.status).toEqual({ phase: "running", player: { code: "playing", stage: plan(10)[0], tableNo: 2 } });
    expect(me.account.balance).toBe(5_000);
    expect(me.account.entry).toEqual({ attempt: 1, state: "playing" });
    expect(me.seat).toEqual({ stage: 0, tableNo: 2, seat: 2, control: "player", race: 2 });
    expect(meTopic(facts(), topics, "u6", IN_PLAY).seat).toEqual({ stage: 0, tableNo: 2, seat: 1, control: "autopilot", race: null });
  });

  it("tells the account what it gave to the cup, as `GET /cup/current` does", () => {
    const given = facts({ field: { entries: 10, checkedIn: 10, donated: donationAmount(250_000) } });
    expect(meTopic(given, liveTopics(given), "u7", { ...IN_PLAY, donated: donationAmount(50_000) }).account.donated).toBe(50_000);
    expect(liveTopics(given).summary.cup.donated).toBe(250_000);
  });

  it("has no control where the table is not live here, and no seat outside the cup that is played", () => {
    const topics = liveTopics(facts());
    expect(meTopic(facts(), topics, "u9", IN_PLAY).seat?.control).toBeNull();
    expect(meTopic(facts(), topics, "stranger", { entry: undefined, balance: 0, standing: undefined, last: undefined }).seat).toBeNull();
    const nextWeek = facts({ current: { ...RUNNING, id: "cup-2026-W52", state: "registration" } });
    expect(meTopic(nextWeek, liveTopics(nextWeek), "u7", IN_PLAY).seat).toBeNull();
  });

  it("takes the latest seat of an account that sat in more than one stage", () => {
    const final = ["u1", "u2", "u6", "u7"].map((userId, index) => seat(1, 1, index as SeatNo, userId));
    const later = played({ ...BASE, tables: [...BASE.tables, { stage: 1, tableNo: 1, state: "seated", round: 0 }], seats: [...BASE.seats, ...final] });
    const me = meTopic(facts({ played: later }), liveTopics(facts({ played: later })), "u7", IN_PLAY);
    expect(me.seat).toEqual({ stage: 1, tableNo: 1, seat: 3, control: null, race: 2 });
  });
});
