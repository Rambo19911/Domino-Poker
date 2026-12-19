import { describe, expect, it } from "vitest";

import { type CupEvent, CupJournal, cupEventKind, JOURNAL_SIZE } from "../../src/cup/cupJournal.js";

/**
 * The admin page's counters read the cup's own log lines. Each line below is
 * one the server writes today (CupConductor, CupTables, CupLive, settleCup and
 * the wake in mountCup), with made-up values.
 */

const C = "cup-2026-W51";
const T = `${C}/0/2`;

describe("the kind of a cup log line", () => {
  it.each([
    ["stop", `[cup] ${C}: STOPPED, its money is not settled: 5 entries play, the stage has 4. The cup stays as it is until someone has looked.`],
    ["stop", `[cup] ${C}: STOPPED earlier, its numbers did not match. Nothing is done with it until someone has looked.`],
    ["stall", `[cup] table ${T}: stuck 12 s past its move_clock, moved on`],
    ["wait", `[cup] ${C}: not paid yet, fees held by registrations that stopped half way: 1 (pass 4)`],
    ["failure", `[cup] ${C}: the stop was not saved (Error 57P01)`],
    ["failure", `[cup] the conductor's lease was not renewed (Error 57P01), failure 2`],
    ["failure", `[cup] the conductor's lease was not given up (Error 57P01)`],
    ["failure", `[cup] the database cannot be reached: the tables are paused`],
    ["failure", `[cup] table ${T}: not opened (Error 57P01), failure 1`],
    ["failure", `[cup] table ${T}: checkpoint not saved (Error 57P01), failure 1`],
    ["failure", `[cup] table ${T}: its result was not written, the table was opened again elsewhere; closed here`],
    ["failure", `[cup] table ${T}: after its checkpoint was saved (TypeError)`],
    ["failure", `[cup] table ${T}: could not be moved on (Error 57P01)`],
    ["failure", `[cup] table ${T}: onEvent failed (TypeError)`],
    ["failure", `[cup] ${C}: 2 of 4 prizes not paid (Error 57P01); the next turn tries again`],
    ["failure", `[cup] ${C}: 1 of 11 fees not returned (Error 57P01); the next turn tries again`],
    ["failure", `[cup] live topics not refreshed: Error 57P01`],
    ["failure", `[cup] live list not read: Error 57P01`],
    ["failure", `[cup] wake failed: Error 57P01`],
    ["recovery", `[cup] the database is reached again: the tables go on`],
    ["recovery", `[cup] table ${T}: opened again, from its checkpoint, deal attempt 2`],
    ["recovery", `[cup] the lease was taken over: 3 tables closed here`],
    ["info", `[cup] ${C}: started with a field of 9, 2 did not check in (12 ms)`],
    ["info", `[cup] ${C}: stage 0 is over, 4 go on (8 ms)`],
    ["info", `[cup] ${C}: the final is over, the cup is finished (9 ms)`],
    ["info", `[cup] ${C}: cancelled at its start, too_few (3 ms)`],
    ["info", `[cup] ${C}: paid, a pool of 420000 to its four finalists (20 ms)`],
    ["info", `[cup] ${C}: refunded, every fee is returned (20 ms)`],
    ["info", `[cup] another server conducts the cups: 3 tables closed here`]
  ])("%s: %s", (kind, line) => {
    expect(cupEventKind(line)).toBe(kind);
  });
});

describe("the journal", () => {
  it("counts every line but the plain ones from its start, and keeps the last lines, the latest first, with their instant", () => {
    let now = 1_000;
    const journal = new CupJournal(() => now);
    now = 2_000;
    journal.add(`[cup] ${C}: started with a field of 9, 2 did not check in (12 ms)`);
    now = 3_000;
    journal.add(`[cup] table ${T}: stuck 12 s past its move_clock, moved on`);
    journal.add(`[cup] wake failed: Error 57P01`);

    expect(journal.view()).toEqual({
      since: 1_000,
      counts: { stop: 0, stall: 1, failure: 1, wait: 0, recovery: 0 },
      recent: [
        { at: 3_000, kind: "failure", line: `[cup] wake failed: Error 57P01`, repeats: 1 },
        { at: 3_000, kind: "stall", line: `[cup] table ${T}: stuck 12 s past its move_clock, moved on`, repeats: 1 },
        { at: 2_000, kind: "info", line: `[cup] ${C}: started with a field of 9, 2 did not check in (12 ms)`, repeats: 1 }
      ]
    });
  });

  it(`keeps the last ${JOURNAL_SIZE} lines and counts them all`, () => {
    const journal = new CupJournal(() => 0);
    for (let index = 0; index <= JOURNAL_SIZE; index += 1) journal.add(`[cup] wake failed: Error ${index}`);

    const view = journal.view();

    expect(view.recent).toHaveLength(JOURNAL_SIZE);
    expect(view.recent[0]!.line).toBe(`[cup] wake failed: Error ${JOURNAL_SIZE}`);
    expect(view.recent.at(-1)!.line).toBe(`[cup] wake failed: Error 1`);
    expect(view.counts.failure).toBe(JOURNAL_SIZE + 1);
  });

  it("keeps a line said again and again once, with how often and when last, so it does not push the rest out; each is counted", () => {
    let now = 0;
    const journal = new CupJournal(() => now);
    journal.add(`[cup] ${C}: not paid yet, fees held by registrations that stopped half way: 1 (pass 1)`);
    for (now = 2_000; now <= 200_000; now += 2_000) journal.add(`[cup] wake failed: error P0001`);
    journal.add(`[cup] ${C}: the admin tried the settlement again: wait`);
    journal.add(`[cup] wake failed: error P0001`);

    const view = journal.view();

    expect(view.recent).toEqual([
      { at: 202_000, kind: "failure", line: `[cup] wake failed: error P0001`, repeats: 1 },
      { at: 202_000, kind: "info", line: `[cup] ${C}: the admin tried the settlement again: wait`, repeats: 1 },
      { at: 200_000, kind: "failure", line: `[cup] wake failed: error P0001`, repeats: 100 },
      { at: 0, kind: "wait", line: `[cup] ${C}: not paid yet, fees held by registrations that stopped half way: 1 (pass 1)`, repeats: 1 }
    ]);
    expect(view.counts.failure).toBe(101);
  });

  it("gives a copy: what a reader does with it does not change the journal", () => {
    const journal = new CupJournal(() => 0);
    journal.add(`[cup] wake failed: Error 1`);
    const view = journal.view();
    Object.assign(view.counts, { failure: 99 });
    (view.recent as CupEvent[]).length = 0;

    expect(journal.view().counts.failure).toBe(1);
    expect(journal.view().recent).toHaveLength(1);
  });
});
