import type { cup } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import type { CupModel } from "../../../lib/cup/model";
import { arenaNotice, canGoToTable, cancelledCup, chatTable, minutesToNextStage, tableCup, tableScreen, type TableFacts } from "../../../lib/cup/table/tableScreen";
import { EMPTY_TABLES, reduceTables, type TableAction, type TableState } from "../../../lib/cup/table/tableState";

import { KEY, NEXT_KEY, OTHER_KEY, RESULT, closedFrame, publicFrame, reply, seatFrame, seatsOf, watchEndedFrame } from "./messages";

function run(...actions: TableAction[]): TableState {
  return actions.reduce(reduceTables, EMPTY_TABLES);
}

const frame = (message: cup.TableServerMessage, now = 5_000): TableAction => ({ type: "frame", message, now });

const FACTS: TableFacts = { cancelled: null, seatedAt: KEY };

describe("what the table screen shows", () => {
  it("shows nothing while no table is shown", () => {
    expect(tableScreen(EMPTY_TABLES, FACTS, 0)).toEqual({ kind: "none" });
    expect(tableScreen(run(frame(seatFrame({ result: RESULT, moment: { kind: "over" } }))), FACTS, 0)).toEqual({ kind: "none" });
  });

  it("puts every instant of the table on this device's clock", () => {
    // The server is 1 000 000 - 4 000 ahead of this device.
    const counting = run(frame(seatFrame({ serverNow: 1_000_000, moment: { kind: "countdown", startsAt: 1_042_000 } }), 4_000));
    const screen = tableScreen(counting, FACTS, 4_500);
    expect(screen.kind === "table" && screen.moment).toEqual({ kind: "countdown", until: 46_000 });
    const result = run(frame(seatFrame({ serverNow: 1_000_000, moment: { kind: "round_result", round: 2, until: 1_008_000 } }), 4_000));
    const shown = tableScreen(result, FACTS, 4_500);
    expect(shown.kind === "table" && shown.moment).toEqual({ kind: "roundResult", round: 2, until: 12_000 });
    const dealing = run(frame(seatFrame({ serverNow: 1_000_000, moment: { kind: "dealing", until: 1_003_000 } }), 4_000));
    const dealt = tableScreen(dealing, FACTS, 4_500);
    expect(dealt.kind === "table" && dealt.moment).toEqual({ kind: "dealing", until: 7_000 });
  });

  it("keeps the result of a table when the next one comes during it, on the result's own time", () => {
    const over = run(frame(seatFrame({ v: 10 }), 1_000), frame(seatFrame({ v: 11, result: RESULT, moment: { kind: "over" } }), 2_000));
    const next = reduceTables(over, frame(seatFrame({ key: NEXT_KEY, v: 2 ** 32, moment: { kind: "countdown", startsAt: 1_060_000 } }), 2_010));
    const screen = tableScreen(next, { ...FACTS, seatedAt: NEXT_KEY }, 3_000);
    expect(screen.kind === "table" && screen.ending).toEqual({ kind: "result", result: RESULT });
    expect(screen.kind === "table" && screen.backAt).toBe(17_000);
  });

  it("goes back to the arena by itself a set time after the result was first seen, also after the table closed", () => {
    const over = run(frame(seatFrame({ v: 10 }), 1_000), frame(seatFrame({ v: 11, result: RESULT, moment: { kind: "over" } }), 2_000), frame(closedFrame(KEY, 12), 2_003));
    const screen = tableScreen(over, FACTS, 3_000);
    expect(screen.kind === "table" && screen.ending).toEqual({ kind: "result", result: RESULT });
    expect(screen.kind === "table" && screen.backAt).toBe(17_000);
    expect(screen.kind === "table" && screen.restoring).toBe(false);
  });

  it("says the cup was cancelled when the table closes for that, and goes back after the same time", () => {
    const closed = run(frame(seatFrame({ v: 10 })), frame(closedFrame(KEY, 11), 6_000));
    const screen = tableScreen(closed, { cancelled: { reason: "admin" }, seatedAt: null }, 6_100);
    expect(screen.kind === "table" && screen.ending).toEqual({ kind: "cancelled", reason: "admin" });
    expect(screen.kind === "table" && screen.backAt).toBe(21_000);
  });

  it("goes back a moment after the table closed when the account no longer sits at it and the cup was not cancelled", () => {
    const closed = run(frame(seatFrame({ v: 10 })), frame(closedFrame(KEY, 11), 6_000));
    const screen = tableScreen(closed, { ...FACTS, seatedAt: null }, 6_100);
    expect(screen.kind === "table" && screen.backAt).toBe(9_000);
    expect(screen.kind === "table" && screen.ending).toBeNull();
    expect(screen.kind === "table" && screen.restoring).toBe(false);
  });

  it("does not call a table that is still played cancelled before it closes", () => {
    const playing = run(frame(seatFrame({ v: 10 })));
    const screen = tableScreen(playing, { cancelled: { reason: "admin" }, seatedAt: null }, 6_100);
    expect(screen.kind === "table" && screen.ending).toBeNull();
    expect(screen.kind === "table" && screen.backAt).toBeNull();
  });

  it("says the cup was cancelled when that becomes known in the moment after the close", () => {
    const closed = run(frame(seatFrame({ v: 10 })), frame(closedFrame(KEY, 11), 6_000));
    const screen = tableScreen(closed, { cancelled: { reason: "server_down" }, seatedAt: null }, 8_500);
    expect(screen.kind === "table" && screen.ending).toEqual({ kind: "cancelled", reason: "server_down" });
    expect(screen.kind === "table" && screen.backAt).toBe(21_000);
  });

  it("waits calmly while a closed table it still sits at is being restored", () => {
    const closed = run(frame(seatFrame({ v: 10 })), frame(closedFrame(KEY, 11), 6_000));
    const screen = tableScreen(closed, FACTS, 60_000);
    expect(screen.kind === "table" && screen.restoring).toBe(true);
    expect(screen.kind === "table" && screen.backAt).toBeNull();
    expect(screen.kind === "table" && screen.ending).toBeNull();
  });

  it("treats a table the server did not send again after the socket came back as closed, after a short grace", () => {
    const back = run(frame(seatFrame({ v: 10 })), { type: "link", link: "lost", now: 9_000 }, { type: "link", link: "open", now: 10_000 });
    const soon = tableScreen(back, { ...FACTS, seatedAt: null }, 11_000);
    expect(soon.kind === "table" && soon.backAt).toBeNull();
    const edge = tableScreen(back, { ...FACTS, seatedAt: null }, 12_000);
    expect(edge.kind === "table" && edge.backAt).toBe(15_000);
    const later = tableScreen(back, { ...FACTS, seatedAt: null }, 12_500);
    expect(later.kind === "table" && later.backAt).toBe(15_000);
  });

  it("says the table continues from a round after a restart while that round is on, and no longer after it", () => {
    const during = run(frame(seatFrame({ recovered: { round: 3 }, game: { currentRound: 3 } })));
    expect(tableScreen(during, FACTS, 0)).toMatchObject({ recovered: 3 });
    const after = run(frame(seatFrame({ recovered: { round: 3 }, game: { currentRound: 4 } })));
    expect(tableScreen(after, FACTS, 0)).toMatchObject({ recovered: null });
  });

  it("tells a pause and the account's own seat played by the autopilot", () => {
    const state = run(frame(seatFrame({ paused: true, seats: seatsOf({ 0: { control: "autopilot" } }) })));
    expect(tableScreen(state, FACTS, 0)).toMatchObject({ paused: true, autopilot: true });
    expect(tableScreen(run(frame(seatFrame())), FACTS, 0)).toMatchObject({ paused: false, autopilot: false });
  });

  it("shows a refused move for a few seconds", () => {
    const state = run(frame(seatFrame({ game: { turnId: "t-1" } })), { type: "sent", requestId: "r1", kind: "turn", turnId: "t-1" }, frame(reply("r1", "CUP_TABLE_TURN_PASSED"), 6_000));
    expect(tableScreen(state, FACTS, 9_000)).toMatchObject({ turnProblem: "CUP_TABLE_TURN_PASSED" });
    expect(tableScreen(state, FACTS, 10_000)).toMatchObject({ turnProblem: null });
  });

  it("shows a watched table as soon as asked for, before its first message", () => {
    const asked = run({ type: "watch", key: OTHER_KEY, requestId: "w1" });
    expect(tableScreen(asked, FACTS, 0)).toEqual({ kind: "opening", key: OTHER_KEY });
    const shown = reduceTables(asked, frame(publicFrame({ v: 3 })));
    expect(tableScreen(shown, FACTS, 0)).toMatchObject({ kind: "table", role: "watch", autopilot: false });
  });

  it("goes back from a watched table the server did not send again after the socket came back", () => {
    const back = run({ type: "watch", key: OTHER_KEY, requestId: "w1" }, frame(publicFrame({ v: 3 })), { type: "link", link: "lost", now: 9_000 }, { type: "link", link: "open", now: 10_000 });
    const screen = tableScreen(back, { ...FACTS, seatedAt: null }, 12_500);
    expect(screen.kind === "table" && screen.backAt).toBe(15_000);
  });
});

describe("what the arena is told", () => {
  const ended = run({ type: "watch", key: OTHER_KEY, requestId: "w1" }, frame(publicFrame({ v: 3 })), frame(watchEndedFrame(), 9_000));

  it("is why watching ended, for a few seconds once the screen is back", () => {
    expect(arenaNotice(ended, 9_100)).toEqual({ kind: "watchEnded" });
    expect(arenaNotice(ended, 15_000)).toBeNull();
  });

  it("is nothing while a table is on the screen", () => {
    const seated = reduceTables(ended, frame(seatFrame({ key: NEXT_KEY, v: 2 ** 32 }), 9_050));
    expect(seated.shown).toBe("seat");
    expect(arenaNotice(seated, 9_100)).toBeNull();
  });
});

describe("where a chat line goes", () => {
  it("goes to the table on the screen: the result's table while it stays, then the next", () => {
    const over = run(frame(seatFrame({ v: 10 })), frame(seatFrame({ v: 11, result: RESULT, moment: { kind: "over" } })));
    const nextCame = reduceTables(over, frame(seatFrame({ key: NEXT_KEY, v: 1 })));
    expect(chatTable(nextCame)).toEqual(KEY);
    expect(chatTable(reduceTables(nextCame, { type: "leave" }))).toEqual(NEXT_KEY);
  });

  it("goes to the watched table while it is shown, and nowhere on the arena", () => {
    expect(chatTable(run(frame(seatFrame()), { type: "watch", key: OTHER_KEY, requestId: "w1" }))).toEqual(OTHER_KEY);
    expect(chatTable(EMPTY_TABLES)).toBeNull();
  });
});

describe("the way to one's own table", () => {
  it("is offered while the account's table is live, not over and not already shown", () => {
    const left = run(frame(seatFrame()), { type: "leave" });
    expect(canGoToTable(left)).toBe(true);
    expect(canGoToTable(reduceTables(left, { type: "open" }))).toBe(false);
    expect(canGoToTable(run(frame(seatFrame({ result: RESULT, moment: { kind: "over" } }))))).toBe(false);
    expect(canGoToTable(run(frame(seatFrame()), { type: "leave" }, frame(closedFrame(KEY, 11))))).toBe(false);
    expect(canGoToTable(EMPTY_TABLES)).toBe(false);
  });
});

describe("the time to the next stage", () => {
  const stage = (tables: readonly { st: cup.TableState; r: number }[]): cup.StageTopic => ({
    cupId: "cup-2026-W51",
    stage: 0,
    players: [],
    tables: tables.map((table, index) => ({ no: index + 1, st: table.st, r: table.r, w: 0, s: [] as unknown as cup.LiveTable["s"] }))
  });

  it("is the rounds the slowest table has left, at the estimate per round, plus the pause before play", () => {
    // The slowest table plays round 2 of 7: rounds 2..7 are left, 6 × 3.3 = 19.8 min, and the 1 min pause.
    expect(minutesToNextStage(stage([{ st: "done", r: 7 }, { st: "play", r: 2 }, { st: "play", r: 5 }]), 7)).toBe(21);
    expect(minutesToNextStage(stage([{ st: "wait", r: 0 }]), 7)).toBe(25);
  });

  it("is nothing to count once every table is done: the next table opens in a moment", () => {
    expect(minutesToNextStage(stage([{ st: "done", r: 7 }]), 7)).toBe(0);
  });
});

describe("whether the table's cup was cancelled", () => {
  const model = (id: string, phase: string, cancelReason: string | null, lastCup: unknown = null) =>
    ({ id, phase, cancelReason, lastCup }) as unknown as Parameters<typeof cancelledCup>[1];

  it("is the cup's own word while the cup is the one shown", () => {
    expect(cancelledCup("cup-2026-W51", model("cup-2026-W51", "cancelled", "admin"))).toEqual({ reason: "admin" });
    expect(cancelledCup("cup-2026-W51", model("cup-2026-W51", "running", null))).toBeNull();
  });

  it("is the last cup's word once the next cup is shown", () => {
    const last = { week: 51, outcome: "cancelled", reason: "start_missed" };
    expect(cancelledCup("cup-2026-W51", model("cup-2026-W52", "registration", null, last))).toEqual({ reason: "start_missed" });
    expect(cancelledCup("cup-2026-W51", model("cup-2026-W52", "registration", null, { ...last, week: 50 }))).toBeNull();
    expect(cancelledCup("cup-2026-W51", model("cup-2026-W52", "registration", null, { week: 51, outcome: "paid" }))).toBeNull();
    expect(cancelledCup("cup-2026-W51", null)).toBeNull();
  });
});

describe("the cup a table belongs to", () => {
  const model = (id: string, phase: string) => ({ id, phase }) as unknown as CupModel;
  const playing = model("cup-2026-W51", "running");
  const paid = model("cup-2026-W51", "finished");
  const next = model("cup-2026-W52", "registration");

  it("is the cup shown while it is the table's", () => {
    expect(tableCup("cup-2026-W51", paid, playing)).toBe(paid);
    expect(tableCup("cup-2026-W51", playing, null)).toBe(playing);
  });

  it("is the one last seen of the table's own once another cup is shown", () => {
    expect(tableCup("cup-2026-W51", next, playing)).toBe(playing);
    expect(tableCup("cup-2026-W51", null, playing)).toBe(playing);
  });

  it("is none rather than another cup", () => {
    expect(tableCup("cup-2026-W51", next, null)).toBeNull();
    expect(tableCup("cup-2026-W51", next, model("cup-2026-W50", "finished"))).toBeNull();
    expect(tableCup("cup-2026-W51", null, null)).toBeNull();
  });
});
