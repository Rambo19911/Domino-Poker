import type { cup } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import {
  biggestPrizes,
  isMine,
  mostCups,
  playingCount,
  raceView,
  seatsOf,
  seatsShown,
  sitterName,
  visibleTables,
  watchOffer
} from "../../lib/cup/tablesView";

import afterCup from "./live/frames-after-cup.json";
import heats from "./live/frames-heats.json";
import { keyOf } from "../publicKey";

type Json = Record<string, unknown>;

function data<T>(frames: readonly unknown[], type: string, topic?: string): T {
  const found = frames.find((frame) => (frame as Json).type === type && (topic === undefined || (frame as Json).topic === topic));
  if (found === undefined) throw new Error(`no ${type} ${topic ?? ""} was recorded`);
  return structuredClone(found as Json)[type === "CUP_SNAPSHOT" ? "data" : "rows"] as T;
}

// The heats of a field of 101 as they began (26 tables, all playing), and the
// heats of a paid cup of nine (3 tables, done, every fate written).
const playing = (): cup.StageTopic => data(heats, "CUP_SNAPSHOT", "stage:0");
const done = (): cup.StageTopic => data(afterCup, "CUP_SNAPSHOT", "stage:0");

describe("a table's seats", () => {
  it("names each person from the stage's players and keeps the bot a bot", () => {
    const stage = done();
    const seats = seatsOf(stage.tables[0]!, stage.players);
    expect(seats.map((seat) => [sitterName(seat.player, "bot"), seat.points, seat.fate])).toEqual([
      ["fill-2026-w52-02", 35, "out"],
      ["cup_owner", 110, "through"],
      ["fill-2026-w52-03", 75, "out"],
      ["bot", 70, null]
    ]);
  });

  it("tells who is away and who the autopilot plays for", () => {
    const stage = playing();
    const base = stage.tables[0]!;
    const table: cup.LiveTable = { ...base, s: [{ p: 0, pts: 5, ap: true }, { p: 1, pts: 0, off: true }, base.s[2], base.s[3]] };
    const [first, second] = seatsOf(table, stage.players);
    expect([first?.autopilot, first?.away, second?.autopilot, second?.away]).toEqual([true, false, false, true]);
  });
});

describe("which tables the tab shows", () => {
  it("all of them, or those playing, or those done", () => {
    expect(visibleTables(playing(), "all", "", null)).toHaveLength(26);
    expect(visibleTables(playing(), "live", "", null)).toHaveLength(26);
    expect(visibleTables(playing(), "done", "", null)).toHaveLength(0);
    expect(visibleTables(done(), "done", "", null)).toHaveLength(3);
    expect(visibleTables(done(), "live", "", null)).toHaveLength(0);
    expect(playingCount(playing())).toBe(26);
    expect(playingCount(done())).toBe(0);
  });

  it("the viewer's own table, and only in its own stage", () => {
    const stage = playing();
    expect(visibleTables(stage, "mine", "", { stage: 0, tableNo: 9 }).map((table) => table.no)).toEqual([9]);
    expect(visibleTables(stage, "mine", "", { stage: 1, tableNo: 9 })).toEqual([]);
    expect(visibleTables(stage, "mine", "", null)).toEqual([]);
    expect(isMine(0, stage.tables[8]!, { stage: 0, tableNo: 9 })).toBe(true);
  });

  it("finds a table by its number and a player by part of the name, whatever the case", () => {
    const stage = playing();
    expect(visibleTables(stage, "all", "12", null).map((table) => table.no)).toEqual([12]);
    expect(visibleTables(stage, "all", " t7 ", null).map((table) => table.no)).toEqual([7]);
    expect(visibleTables(stage, "all", "#26", null).map((table) => table.no)).toEqual([26]);
    expect(visibleTables(stage, "all", "CUP_P1", null).map((table) => table.no)).toEqual([9]);
    expect(visibleTables(stage, "all", "nobody-here", null)).toEqual([]);
  });
});

describe("the runners-up race", () => {
  const race = (): cup.RaceTopic => data(heats, "CUP_SNAPSHOT", "race");

  it("numbers the rows, draws the cut under the last place that goes through, and counts the tables still playing", () => {
    const view = raceView(race(), null, null);
    expect(view.lines[0]).toMatchObject({ place: 1, cutBelow: false });
    expect(view.lines.filter((line) => line.cutBelow).map((line) => line.place)).toEqual([6]);
    expect(view).toMatchObject({ lucky: 6, live: 26, final: false, myPlaceBelow: null });
    expect(raceView({ ...race(), tablesDone: 20 }, null, null).live).toBe(6);
  });

  it("marks the viewer's own row, or tells the viewer's place when it is further down", () => {
    const rows = race().rows;
    expect(raceView(race(), rows[2]!.u, 3).lines.filter((line) => line.mine).map((line) => line.place)).toEqual([3]);
    expect(raceView(race(), "someone-else", 37).myPlaceBelow).toBe(37);
    expect(raceView(race(), "someone-else", null).myPlaceBelow).toBeNull();
  });

  it("has no cut line under the last row", () => {
    const short = { ...race(), lucky: 3, rows: race().rows.slice(0, 3) };
    expect(raceView(short, null, null).lines.some((line) => line.cutBelow)).toBe(false);
  });
});

describe("the champions", () => {
  const rows = (): cup.ChampionRow[] => data(afterCup, "CUP_CHAMPIONS_LIST");

  it("counts the cups each champion won, most first", () => {
    const extra: cup.ChampionRow = { ...rows()[0]!, u: keyOf("other"), n: "Ilze", cupId: "cup-2026-W50", prize: 500_000 };
    // Ilze's one cup comes first in the list: the count, not the order, puts cup_p4 on top.
    expect(mostCups([extra, ...rows()], 5).map((each) => [each.player.n, each.cups])).toEqual([
      ["cup_p4", 2],
      ["Ilze", 1]
    ]);
    expect(mostCups([...rows(), extra], 1)).toHaveLength(1);
  });

  it("lists the biggest prizes first", () => {
    const extra: cup.ChampionRow = { ...rows()[0]!, u: keyOf("other"), n: "Ilze", cupId: "cup-2026-W50", prize: 500_000 };
    expect(biggestPrizes([...rows(), extra], 2).map((row) => row.prize)).toEqual([500_000, 190_000]);
  });
});

describe("the seats of a finished table", () => {
  it("are listed by how the table ended, best first, a bot where its points put it", () => {
    const stage = done();
    expect(seatsShown(stage.tables[0]!, stage.players).map((seat) => [sitterName(seat.player, "bot"), seat.points])).toEqual([
      ["cup_owner", 110],
      ["fill-2026-w52-03", 75],
      ["bot", 70],
      ["fill-2026-w52-02", 35]
    ]);
  });

  it("are listed by place in the final, where places are the prizes", () => {
    const stage = done();
    const base = stage.tables[0]!;
    const table: cup.LiveTable = { ...base, s: [{ p: 0, pts: 90, pl: 1 }, { p: 1, pts: 40, pl: 3 }, { p: 2, pts: 20, pl: 4 }, { p: 3, pts: 90, pl: 2 }] };
    expect(seatsShown(table, stage.players).map((seat) => seat.place)).toEqual([1, 2, 3, 4]);
    const tie: cup.LiveTable = { ...base, s: [{ p: 0, pts: 90, pl: 2 }, { p: 1, pts: 40, pl: 3 }, { p: 2, pts: 20, pl: 4 }, { p: 3, pts: 90, pl: 1 }] };
    expect(seatsShown(tie, stage.players).map((seat) => seat.place)).toEqual([1, 2, 3, 4]);
  });

  it("put a bot after the people it ties with: it holds no place", () => {
    const stage = done();
    const base = stage.tables[0]!;
    const table: cup.LiveTable = { ...base, s: [{ p: null, pts: 50 }, { p: 1, pts: 50, pl: 2 }, { p: 2, pts: 90, pl: 1 }, { p: 3, pts: 10, pl: 3 }] };
    expect(seatsShown(table, stage.players).map((seat) => seat.place)).toEqual([1, 2, null, 3]);
  });

  it("keep their seat order while the table plays", () => {
    const stage = playing();
    expect(seatsShown(stage.tables[0]!, stage.players)).toEqual(seatsOf(stage.tables[0]!, stage.players));
  });
});

describe("whether a table can be watched", () => {
  const stage = playing();
  const table = stage.tables[1]!;
  const free = { signedIn: true, mine: null, playing: false };

  it("opens the account's own table, and watches another once the account's own is over", () => {
    expect(watchOffer(stage, stage.tables[0]!, { ...free, mine: { stage: 0, tableNo: stage.tables[0]!.no }, playing: true }, false)).toEqual({ kind: "own" });
    expect(watchOffer(stage, table, free, false)).toEqual({ kind: "watch" });
  });

  it("says no up front to a guest, to a player whose own table still plays, and to a full table but the final's", () => {
    expect(watchOffer(stage, table, { ...free, signedIn: false }, false)).toEqual({ kind: "no", why: "account" });
    expect(watchOffer(stage, table, { ...free, mine: { stage: 0, tableNo: stage.tables[0]!.no }, playing: true }, false)).toEqual({ kind: "no", why: "playing" });
    const full = { ...table, w: 200 };
    expect(watchOffer(stage, full, free, false)).toEqual({ kind: "no", why: "full" });
    expect(watchOffer(stage, { ...table, w: 199 }, free, false)).toEqual({ kind: "watch" });
    expect(watchOffer(stage, full, free, true)).toEqual({ kind: "watch" });
  });

  it("opens nothing from a finished table, someone else's or the account's own, in the heats and in the final", () => {
    const over: cup.LiveTable = { ...table, st: "done" };
    const finished = { kind: "no", why: "finished" };
    expect(watchOffer(stage, over, free, false)).toEqual(finished);
    expect(watchOffer(stage, over, free, true)).toEqual(finished);
    expect(watchOffer(stage, over, { ...free, mine: { stage: 0, tableNo: over.no } }, false)).toEqual(finished);
    expect(watchOffer(stage, over, { ...free, signedIn: false }, false)).toEqual(finished);
  });
});
