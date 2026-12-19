import { cup } from "@domino-poker/shared";
import { afterEach, expect, it, vi } from "vitest";

import { HEARTBEAT_MS, LEASE_TTL_MS } from "../../src/cup/CupConductor.js";
import { WAKE_INTERVAL_MS } from "../../src/cup/mountCup.js";
import type { Client } from "./netWorld.js";
import { describeIfPostgres } from "./pgSchema.js";
import { CUP_ID, FEE, GAP, PlayWorld, START } from "./playWorld.js";

/**
 * A cup after its server stops: a crash at any point, a restart, a second
 * server on the same database, and a database that cannot be reached. Each
 * new process knows only what the database holds. The tests read what a
 * player's connection, the rows, the ledger and the log show.
 */

const { recoveryLimitMs, pauseAfterMs, startGraceMs } = cup.CUP_CONFIG;

// Every test plays thousands of fake-clock steps against a real database: its real time grows with the
// machine's load, not with what it checks. vitest's 5 s default timed them out under a parallel test run.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

describeIfPostgres("Weekly Cup: after the server stops (real PostgreSQL, real tables, fake clock)", () => {
  let world: PlayWorld;

  afterEach(async () => {
    expect(world.wakeFailures).toEqual([]);
    expect(world.net.logged).toEqual([]);
    expect(world.lines.filter((line) => /SECRET|[0-9a-f]{64}/u.test(line))).toEqual([]);
    await world.close();
  });

  async function beforeTheStart(present: number, absent = 0): Promise<{ present: string[]; absent: string[] }> {
    world = await PlayWorld.open();
    const ids = await world.addAccounts(present + absent);
    const field = { present: ids.slice(0, present), absent: ids.slice(present) };
    await world.toTheStart(field.present, field.absent);
    return field;
  }

  async function connectAt(stage: number, tableNo: number): Promise<Client> {
    const table = (await world.drawn(stage)).find((drawn) => drawn.tableNo === tableNo)!;
    const seat = table.seats.find((at): at is cup.UserSeat => at.kind === "user")!;
    return world.net.connect(seat.userId);
  }

  const checkpointOf = async (tableNo: number): Promise<{ round_no: number; state_json: string } | undefined> =>
    (await world.rows<{ round_no: number; state_json: string }>(`SELECT round_no, state_json FROM cup_checkpoints WHERE stage_idx = 0 AND table_no = $1`, [tableNo]))[0];
  const attemptsOf = async (stage = 0): Promise<number[]> => (await world.tables(stage)).map((table) => table.deal_attempt);

  it("a crash in the middle of a round: the next process waits for the lease to run out, rebuilds the table from its last saved round, and deals the next one with a new deal attempt", async () => {
    await beforeTheStart(9);
    await world.advanceTo(START);
    const seatedId = (await world.drawn(0))[0]!.seats.find((at): at is cup.UserSeat => at.kind === "user")!.userId;
    const seated = await world.net.connect(seatedId);
    await world.run(() => seated.table()?.view.game.currentRound === 2);
    await world.advanceTo(world.clock.now() + 3_000);
    const saved = await checkpointOf(1);
    expect(saved?.round_no).toBe(1);
    const opened = world.opened.length;

    await world.crash();
    const crashedAt = world.clock.now();
    await world.startAgain();
    await world.advanceTo(crashedAt + LEASE_TTL_MS - HEARTBEAT_MS);
    // The dead one's lease still runs: nothing is opened twice.
    expect(world.opened).toHaveLength(opened);

    await world.advanceTo(crashedAt + LEASE_TTL_MS + WAKE_INTERVAL_MS);
    const again = world.opened.slice(opened);
    expect(again.map((table) => [table.input.table.tableNo, table.input.dealAttempt])).toEqual([1, 2, 3].map((tableNo) => [tableNo, 2]));
    expect(await attemptsOf()).toEqual([2, 2, 2]);
    // Rebuilt from exactly what was saved: the points of the round that was played are kept.
    expect(JSON.stringify(again[0]!.from)).toBe(saved!.state_json);
    expect(world.lines).toContain(`[cup] table ${CUP_ID}/0/1: opened again, from its last saved round, deal attempt 2`);

    const back = await world.net.connect(seatedId);
    expect(back.table()?.view).toMatchObject({ cupId: CUP_ID, recovered: { round: 2 } });
    expect(back.table()?.view.game.currentRound).toBe(2);

    // The heats are played to their end on the new process.
    await world.run(() => world.decisions.length === 2);
    expect(await world.cup()).toMatchObject({ state: "running", stage_idx: 1 });
  }, 30_000);

  it("a crash during the countdown, back before its end: the countdown goes on to the same start, and nothing is said to the players", async () => {
    await beforeTheStart(9);
    await world.advanceTo(START + 10_000);
    await world.crash();
    world.clock.advance(10_000);
    await world.startAgain();
    await world.advanceTo(START + 10_000 + LEASE_TTL_MS + WAKE_INTERVAL_MS);

    const again = world.opened.slice(3);
    expect(again.map((table) => [table.input.dealAttempt, table.input.startsAt])).toEqual([1, 2, 3].map(() => [2, START + GAP]));
    const client = await connectAt(0, 2);
    expect(client.table()?.view).toMatchObject({ moment: { kind: "countdown", startsAt: START + GAP } });
    expect(client.table()?.view).not.toHaveProperty("recovered");
    expect(world.lines.filter((line) => line.includes("opened again"))).toEqual([1, 2, 3].map((tableNo) => `[cup] table ${CUP_ID}/0/${tableNo}: opened again, counting down, deal attempt 2`));
  });

  it("a crash during the countdown, back after its end: nothing was dealt, so a full countdown starts from the return", async () => {
    await beforeTheStart(9);
    await world.advanceTo(START + 10_000);
    await world.crash();
    world.clock.advance(2 * 60_000);
    const back = world.clock.now();
    await world.startAgain();

    const again = world.opened.slice(3);
    expect(again.map((table) => table.input.startsAt)).toEqual([back + GAP, back + GAP, back + GAP]);
    const client = await connectAt(0, 1);
    expect(client.table()?.view).toMatchObject({ moment: { kind: "countdown", startsAt: back + GAP } });
  });

  it("a crash right after a stage ended, before the final was opened: the next process opens the final", async () => {
    await beforeTheStart(9);
    await world.advanceTo(START);
    let ended = false;
    world.before = async (method) => {
      if (method === "stageToOpen" && world.decisions.length === 2 && !ended) {
        // The process dies right after the end of the heats was committed.
        ended = true;
        world.dieAfter(0);
      }
    };
    await world.run(() => ended);
    world.before = () => Promise.resolve();
    await world.crash();
    world.wakeFailures.length = 0;
    expect(await world.cup()).toMatchObject({ state: "running", stage_idx: 1 });
    expect((await world.tables(1)).map((table) => table.deal_attempt)).toEqual([0]);
    world.clock.advance(LEASE_TTL_MS);
    await world.startAgain();

    // Never opened before: opened as it would have been, one gap after the heats ended, with its first deal attempt.
    const final = world.opened.filter((table) => table.input.table.stage === 1);
    expect(final.map((table) => [table.input.dealAttempt, table.opening])).toEqual([[1, { watchers: "unlimited" }]]);
    expect((await world.tables(1)).map((table) => table.deal_attempt)).toEqual([1]);
    expect(world.lines.filter((line) => line.includes("opened again"))).toEqual([]);
  }, 30_000);

  it("down longer than a running cup survives: it is cancelled as server_down, and every fee is back, the no-shows' too", async () => {
    const { present, absent } = await beforeTheStart(9, 2);
    await world.advanceTo(START + GAP + 30_000);
    await world.crash();
    world.clock.advance(recoveryLimitMs + 1_000);
    await world.startAgain();
    await world.advanceTo(world.clock.now() + 2 * WAKE_INTERVAL_MS);

    expect(await world.cup()).toMatchObject({ state: "refunded", cancel_reason: "server_down" });
    expect(await world.balances([...present, ...absent])).toEqual([...present, ...absent].map(() => FEE));
    expect(await world.feesHeld()).toBe(0);
    expect(world.lines).toContainEqual(expect.stringMatching(new RegExp(`^\\[cup\\] ${CUP_ID}: cancelled, server_down`, "u")));
    // No table of it is opened again.
    expect(world.opened).toHaveLength(3);
  });

  it("down across the start instant for longer than a start may be late: the cup is cancelled as start_missed and refunded", async () => {
    const { present } = await beforeTheStart(9);
    await world.crash();
    world.clock.advance(startGraceMs + 60_000);
    await world.startAgain();
    await world.advanceTo(world.clock.now() + 2 * WAKE_INTERVAL_MS);

    expect(await world.cup()).toMatchObject({ state: "refunded", cancel_reason: "start_missed" });
    expect(await world.balances(present)).toEqual(present.map(() => FEE));
    expect(world.opened).toEqual([]);
  });

  it("down across the start instant for a few minutes: the cup starts on return, and its tables count down a full gap from then", async () => {
    await beforeTheStart(9);
    await world.crash();
    world.clock.advance(3 * 60_000);
    const back = world.clock.now();
    await world.startAgain();

    expect(await world.cup()).toMatchObject({ state: "running", stage_idx: 0 });
    expect(world.opened.map((table) => [table.input.dealAttempt, table.input.startsAt])).toEqual([1, 2, 3].map(() => [1, back + GAP]));
  });

  it("two servers on one database: only the one holding the lease opens tables; the other takes over when the first cannot reach the database, and the first then closes its tables", async () => {
    await beforeTheStart(9);
    const other = world.anotherProcess("second");
    // The first cannot write the start for a moment: the second, without the lease, does not write it either.
    world.fault = (method) => method === "start";
    await world.advanceTo(START);
    await other.conductor.conduct();
    expect(await world.cup()).toMatchObject({ state: "check_in" });
    world.fault = () => false;
    world.wakeFailures.length = 0;
    await world.advanceTo(START + WAKE_INTERVAL_MS);
    await other.conductor.conduct();
    expect(world.opened).toHaveLength(3);
    expect(other.opened).toEqual([]);
    expect(other.lines).toEqual([]);

    // The first loses its connection to the database: it cannot renew, and its writes fail.
    world.fault = (method) => method === "lease" || method === "saveCheckpoint" || method === "saveResult";
    const lostAt = world.clock.now();
    await world.advanceTo(lostAt + LEASE_TTL_MS + 1);
    await other.conductor.conduct();
    expect(other.opened.map((input) => [input.table.tableNo, input.dealAttempt])).toEqual([1, 2, 3].map((tableNo) => [tableNo, 2]));

    // It reaches the database again: the lease is not its own any more, and its tables are closed here.
    world.fault = () => false;
    await world.advanceTo(world.clock.now() + HEARTBEAT_MS);
    // Each is closed by the first of: a write the database refuses, or a renewal that finds the lease taken.
    expect(world.closed).toHaveLength(3);
    expect(world.lines.filter((line) => /another server conducts the cups|opened again elsewhere/u.test(line)).length).toBeGreaterThan(0);
    world.wakeFailures.length = 0;
    expect(await attemptsOf()).toEqual([2, 2, 2]);
    // What the first's tables wrote meanwhile is refused: the database holds the second's deal attempt only.
    const results = await world.rows<{ n: number }>(`SELECT count(*)::int AS n FROM cup_tables WHERE stage_idx = 0 AND state = 'complete'`);
    expect(results[0]!.n).toBe(0);
  }, 30_000);

  it("a server that stops gives the lease up: the next one conducts at once", async () => {
    await beforeTheStart(9);
    await world.advanceTo(START);
    const other = world.anotherProcess("second");
    await world.stopCup();
    world.net.tables.stop();
    await other.conductor.conduct();
    expect(other.opened.map((input) => input.dealAttempt)).toEqual([2, 2, 2]);
  });

  it("the database cannot be reached for a minute: the tables say they are paused; reached again, they go on and say nothing", async () => {
    await beforeTheStart(9);
    await world.advanceTo(START + GAP + 5_000);
    const seated = await connectAt(0, 1);
    world.fault = (method) => method === "lease";
    const lostAt = world.clock.now();

    await world.advanceTo(lostAt + pauseAfterMs + HEARTBEAT_MS);
    expect(seated.table()?.view.paused).toBe(true);
    expect(world.lines).toContain("[cup] the database cannot be reached: the tables are paused");
    // Every pass and every heartbeat fails: said at the 1st, 2nd, 4th, 8th... only, so a minute of them does not fill the log.
    const said = world.lines.filter((line) => line.includes("lease was not renewed")).map((line) => Number(/failure (\d+)$/u.exec(line)?.[1]));
    expect(said).toEqual([1, 2, 4, 8, 16, 32]);
    expect(world.wakeFailures.length).toBeGreaterThan(20);

    world.fault = () => false;
    await world.advanceTo(world.clock.now() + HEARTBEAT_MS);
    expect(seated.table()?.view).not.toHaveProperty("paused");
    expect(world.lines).toContain("[cup] the database is reached again: the tables go on");
    expect(await world.cup()).toMatchObject({ state: "running" });
    world.wakeFailures.length = 0;
  });

  it("the database cannot be reached for longer than a running cup survives: once it is, the cup is cancelled and every fee is back", async () => {
    const { present } = await beforeTheStart(9);
    await world.advanceTo(START + GAP + 5_000);
    world.fault = (method) => method === "lease";
    await world.advanceTo(world.clock.now() + recoveryLimitMs + HEARTBEAT_MS);
    expect(await world.cup()).toMatchObject({ state: "running" });

    world.fault = () => false;
    await world.advanceTo(world.clock.now() + 3 * WAKE_INTERVAL_MS);
    expect(await world.cup()).toMatchObject({ state: "refunded", cancel_reason: "server_down" });
    expect(await world.balances(present)).toEqual(present.map(() => FEE));
    expect(world.closed).toHaveLength(3);
    world.wakeFailures.length = 0;
  }, 30_000);

  it("a table opened again elsewhere: its next write here is refused, said, and the table is closed here", async () => {
    await beforeTheStart(9);
    await world.advanceTo(START);
    // What another server's claim does: the table's deal attempt moves on in the database.
    const [lease] = await world.rows<{ owner: string }>(`SELECT owner FROM cup_conductor`);
    expect(await world.anotherStore().play.claimTable({ cupId: CUP_ID, stage: 0, tableNo: 1 }, { seen: 1, owner: lease!.owner })).toMatchObject({ dealAttempt: 2 });

    await world.run(() => world.closed.length > 0);
    expect(world.closed).toEqual([{ cupId: CUP_ID, stage: 0, tableNo: 1 }]);
    expect(world.lines).toContain(`[cup] table ${CUP_ID}/0/1: its checkpoint was not written, the table was opened again elsewhere; closed here`);
    expect(await world.rows(`SELECT round_no FROM cup_checkpoints WHERE table_no = 1`)).toEqual([]);
  });

  it("a flaky database: renewals fail long enough to pause while a claim still succeeds; a table opened then is paused too, and its timeouts hand no seat to the autopilot", async () => {
    await beforeTheStart(9);
    let flaked = false;
    world.before = async (method) => {
      // The pass renewed and is opening its tables; before the third claim the heartbeats fail for over a minute.
      if (method === "claimTable" && world.opened.length === 2 && !flaked) {
        flaked = true;
        world.fault = (failing) => failing === "lease";
        world.clock.advance(pauseAfterMs + HEARTBEAT_MS);
      }
    };
    await world.advanceTo(START);
    expect(world.opened.map((table) => table.input.table.tableNo)).toEqual([1, 2, 3]);
    expect(world.lines).toContain("[cup] the database cannot be reached: the tables are paused");
    const third = await connectAt(0, 3);
    expect(third.table()?.view.paused).toBe(true);

    // Its seat never moves; while paused, the move clocks that run out keep it with its player.
    const seat = third.table()!.view.you.seat;
    await world.advanceTo(world.clock.now() + 8 * 60_000);
    const view = third.table()!.view;
    expect(view.paused).toBe(true);
    expect(view.seats[seat]).toMatchObject({ kind: "user", control: "player" });
    world.wakeFailures.length = 0;
    world.fault = () => false;
  }, 30_000);

  it("a server whose wake loop is far apart still pauses its tables a minute after the database is gone: its heartbeat sees it", async () => {
    world = await PlayWorld.open({ wakeEveryMs: 60 * 60_000 });
    const ids = await world.addAccounts(9);
    await world.toTheStart(ids);
    await world.advanceTo(START + GAP + 5_000);
    const seated = await connectAt(0, 1);
    world.fault = (method) => method === "lease";
    await world.advanceTo(world.clock.now() + pauseAfterMs + HEARTBEAT_MS);
    expect(seated.table()?.view.paused).toBe(true);
    world.fault = () => false;
  });

  it("a cup stopped because its numbers did not match stays stopped after a restart, and the new process says so once", async () => {
    const { absent } = await beforeTheStart(9, 1);
    await world.advanceTo(START);
    await world.rows(`UPDATE cup_entries SET state = 'playing' WHERE user_id = $1`, [absent[0]]);
    await world.run(() => world.lines.some((line) => line.includes("STOPPED")));
    const [row] = await world.rows<{ halted: string | null }>(`SELECT halted FROM cups WHERE id = $1`, [CUP_ID]);
    expect(row?.halted).toBe("5 entries play, the stage has 4");

    await world.restart();
    await world.advanceTo(world.clock.now() + 10 * WAKE_INTERVAL_MS);
    // Said once, and not looked at again: no second "STOPPED," line of a pass that tried it.
    expect(world.lines.filter((line) => line.includes("STOPPED"))).toEqual([
      `[cup] ${CUP_ID}: STOPPED, nothing was written: 5 entries play, the stage has 4. The cup stays as it is until someone has looked.`,
      `[cup] ${CUP_ID}: STOPPED earlier, its numbers did not match. Nothing is done with it until someone has looked.`
    ]);
    expect(await world.cup()).toMatchObject({ state: "running", stage_idx: 0 });
  });
});
