import { cup } from "@domino-poker/shared";
import { afterEach, expect, it } from "vitest";

import { TABLE_WRITE_RETRY_MS } from "../../src/cup/CupConductor.js";
import { WAKE_INTERVAL_MS } from "../../src/cup/mountCup.js";
import type { Client } from "./netWorld.js";
import { describeIfPostgres } from "./pgSchema.js";
import { CUP_ID, FEE, GAP, nameOf, PlayWorld, START, type PlayWorldOptions } from "./playWorld.js";

/**
 * The conductor as the server runs it: the real service, wake loop, store on
 * PostgreSQL and tables behind the real gateway, on a clock the test moves.
 * Nobody calls a transition here: the clock comes to an instant, a table ends
 * its match, and the test reads what the database, the logs and a player's
 * connection show afterwards.
 */

const HOUR = 60 * 60 * 1000;
const SECRETS = /SECRET|[0-9a-f]{64}/u;

describeIfPostgres("Weekly Cup: the conductor (real PostgreSQL, real tables, fake clock)", () => {
  let world: PlayWorld;

  afterEach(async () => {
    expect(world.wakeFailures).toEqual([]);
    expect(world.net.logged).toEqual([]);
    // Whatever was logged, it never quotes a row or an error: no seed, and nothing of the fault's message.
    expect(world.lines.filter((line) => SECRETS.test(line))).toEqual([]);
    await world.close();
  });

  /** A cup one millisecond before its start: `present` accounts checked in, `absent` only registered. */
  async function beforeTheStart(present: number, absent = 0, options: PlayWorldOptions = {}): Promise<{ present: string[]; absent: string[] }> {
    world = await PlayWorld.open(options);
    const ids = await world.addAccounts(present + absent);
    const field = { present: ids.slice(0, present), absent: ids.slice(present) };
    await world.toTheStart(field.present, field.absent);
    return field;
  }

  /** A connection of an account that sits at the table, or of the first one that does. */
  async function connectAt(stage: number, tableNo: number): Promise<Client> {
    const table = (await world.drawn(stage)).find((drawn) => drawn.tableNo === tableNo)!;
    const seat = table.seats.find((at): at is cup.UserSeat => at.kind === "user")!;
    return world.net.connect(seat.userId);
  }

  const key = (stage: number, tableNo: number): cup.TableKey => ({ cupId: CUP_ID, stage, tableNo });
  const stageOver = (stage: number) => () => world.decisions.some((decision) => decision.kind !== "run" && decision.kind !== "cancel" && decision.stage === stage);
  const failuresOf = (kind: string): string[] => world.lines.filter((line) => line.includes(`${kind} not saved`));

  it("at its start instant the cup starts by itself, and the tables of the heats are opened with what the database holds", async () => {
    // The wake loop is an hour away: it is the start instant itself that wakes the conductor.
    const { present, absent } = await beforeTheStart(9, 1, { wakeEveryMs: HOUR });
    expect(world.opened).toEqual([]);
    expect((await world.cup()).state).toBe("check_in");

    await world.advanceTo(START);

    expect(await world.cup()).toMatchObject({ state: "running", stage_idx: 0, field_size: 9 });
    const seed = await world.seed();
    const drawn = await world.drawn(0);
    expect(drawn).toEqual(cup.draw(seed, { index: 0, tables: 3 }, present));
    expect(world.opened).toEqual(
      drawn.map((table) => ({
        at: START,
        opening: {},
        input: {
          cupId: CUP_ID,
          table,
          masterSeed: seed,
          displayNames: Object.fromEntries(table.seats.flatMap((seat) => (seat.kind === "user" ? [[seat.userId, nameOf(seat.userId)]] : []))),
          dealAttempt: 0,
          rounds: 7,
          startsAt: START + GAP
        }
      }))
    );
    expect((await world.stages())[0]).toMatchObject({ state: "running", started_at: START + GAP });
    expect(world.lines).toEqual([expect.stringMatching(/^\[cup\] cup-2026-W51: started with a field of 9, 1 did not check in \(\d+ ms\)$/u)]);
    expect((await world.entries()).find((row) => row.user_id === absent[0])?.state).toBe("no_show");
  });

  it("a player's connection is sent its table at the start instant: a countdown to one gap later, then the first deal", async () => {
    const { present } = await beforeTheStart(9);
    const clients = await world.net.connectAll(present);

    await world.advanceTo(START);

    for (const client of clients) {
      expect(client.tables()).toHaveLength(1);
      expect(client.table()?.view).toMatchObject({ cupId: CUP_ID, stage: 0, moment: { kind: "countdown", startsAt: START + GAP } });
      expect(client.table()?.view.you.hand).toEqual([]);
    }
    const view = await world.service.current(present[0]);
    const mine = clients[0]!.table()!.view;
    expect(view.cup.state).toBe("running");
    expect(view.me?.standing).toEqual({ kind: "playing", stage: 0, tableNo: mine.tableNo });

    await world.advanceTo(START + GAP - 1);
    expect(clients[0]!.table()?.view.moment.kind).toBe("countdown");
    await world.advanceTo(START + GAP);
    expect(clients.map((client) => client.table()?.view.moment.kind)).toEqual(Array.from({ length: 9 }, () => "dealing"));
    expect(clients[0]!.table()?.view.you.hand).toHaveLength(7);
  });

  it("a start that fails is made by the wake loop's next turn, and play starts one gap after the draw that was written", async () => {
    await beforeTheStart(9);
    world.fault = (method) => method === "start" && world.faults === 0;

    await world.advanceTo(START);
    expect((await world.cup()).state).toBe("check_in");
    expect(world.opened).toEqual([]);
    expect(world.wakeFailures).toHaveLength(1);

    await world.advanceTo(START + WAKE_INTERVAL_MS);
    const startedAt = world.opened[0]!.at;
    expect(startedAt).toBeGreaterThan(START);
    expect(startedAt).toBeLessThanOrEqual(START + WAKE_INTERVAL_MS);
    expect(world.opened.map((opened) => opened.input.startsAt)).toEqual([startedAt + GAP, startedAt + GAP, startedAt + GAP]);
    expect((await world.stages())[0]?.started_at).toBe(startedAt + GAP);
    world.wakeFailures.length = 0;
  });

  it("a field of 8 is cancelled at the start: no table is opened, the fees stay held, and the view says so to everyone", async () => {
    const { present, absent } = await beforeTheStart(8, 2);
    const clients = await world.net.connectAll(present);

    await world.advanceTo(START + 10 * WAKE_INTERVAL_MS);

    expect(await world.cup()).toMatchObject({ state: "cancelled", stage_idx: null, cancel_reason: "below_min_field" });
    expect(world.opened).toEqual([]);
    expect(clients.flatMap((client) => client.cupFrames())).toEqual([]);
    expect(world.lines).toEqual([expect.stringMatching(/^\[cup\] cup-2026-W51: cancelled at its start, below_min_field \(\d+ ms\)$/u)]);
    expect((await world.service.current()).cup).toMatchObject({ id: CUP_ID, state: "cancelled" });
    const mine = await world.service.current(present[0]);
    expect(mine.me).toMatchObject({ entry: { state: "checked_in" }, balance: 0 });
    expect(mine.me?.standing).toBeUndefined();
    expect((await world.service.current(absent[0])).me?.entry?.state).toBe("no_show");
    // Refunds are the next slice's: until then the cup holds every fee it took.
    expect(await world.feesHeld()).toBe(10 * FEE);
    // Nothing a cancelled cup allows: every command is refused, and nothing is written.
    expect((await world.service.checkIn(absent[1]!, CUP_ID)).ok).toBe(false);
    expect((await world.service.withdraw(present[1]!, CUP_ID)).ok).toBe(false);
    expect(await world.feesHeld()).toBe(10 * FEE);
  });

  it("each round that ends is saved before the next is dealt: the checkpoint and the table's round, in the database", async () => {
    await beforeTheStart(9);
    await world.advanceTo(START);
    const client = await connectAt(0, 2);

    await world.run(() => client.table()?.view.game.currentRound === 2);

    const saved = await world.rows<{ table_no: number; round_no: number; state_json: string }>(`SELECT table_no, round_no, state_json FROM cup_checkpoints WHERE table_no = 2`);
    expect(saved).toMatchObject([{ table_no: 2, round_no: 1 }]);
    const checkpoint = JSON.parse(saved[0]!.state_json) as { cupId: string; stage: number; tableNo: number; rounds: unknown[] };
    expect(checkpoint).toMatchObject({ cupId: CUP_ID, stage: 0, tableNo: 2 });
    expect(checkpoint.rounds).toHaveLength(1);
    expect((await world.tables(0)).find((row) => row.table_no === 2)).toMatchObject({ state: "running", round_no: 1 });

    await world.run(() => client.table()?.view.game.currentRound === 3);
    expect(await world.rows(`SELECT round_no FROM cup_checkpoints WHERE table_no = 2`)).toEqual([{ round_no: 2 }]);
  });

  it("a checkpoint that cannot be written is tried again and again, and the table waits: nothing is dealt until it is saved", async () => {
    await beforeTheStart(9);
    await world.advanceTo(START);
    const client = await connectAt(0, 1);
    const other = await connectAt(0, 3);
    world.fault = (method, table) => method === "saveCheckpoint" && table?.tableNo === 1 && world.faults < 4;

    await world.run(() => world.faults === 1);
    const failedAt = world.clock.now();
    const waiting = { game: { currentRound: 1 }, moment: { kind: "round_result", round: 1 } };
    expect(client.table()?.view).toMatchObject(waiting);
    expect(client.table()?.view.moment).not.toHaveProperty("until");

    // The tries come 250, 500, 1000 and 2000 ms after the failure before them.
    let at = failedAt;
    for (const [index, wait] of TABLE_WRITE_RETRY_MS.slice(0, 4).entries()) {
      await world.advanceTo(at + wait - 1);
      expect(world.faults).toBe(index + 1);
      at += wait;
      await world.advanceTo(at);
      expect(world.faults).toBe(Math.min(index + 2, 4));
      if (index < 3) {
        expect(client.table()?.view).toMatchObject(waiting);
        expect(await world.rows(`SELECT 1 FROM cup_checkpoints WHERE table_no = 1`)).toEqual([]);
      }
    }
    expect(at).toBe(failedAt + 3_750);

    // The fifth try wrote it: the round's result is on show for the rest of its time, and round 2 is dealt.
    expect(await world.rows(`SELECT round_no FROM cup_checkpoints WHERE table_no = 1`)).toEqual([{ round_no: 1 }]);
    expect(client.table()?.view.moment).toMatchObject({ kind: "round_result", round: 1, until: expect.any(Number) as number });
    expect(client.tables().every((message) => message.view.game.currentRound === 1)).toBe(true);
    await world.run(() => client.table()?.view.game.currentRound === 2);
    expect(failuresOf("checkpoint")).toEqual([1, 2, 3, 4].map((nth) => `[cup] table ${CUP_ID}/0/1: checkpoint not saved (Error 57P01), failure ${nth}`));
    // The table next to it was not held up by any of this.
    await world.run(() => other.table()?.view.game.currentRound === 2);
    expect(await world.rows(`SELECT round_no FROM cup_checkpoints WHERE table_no = 3`)).toEqual([{ round_no: 1 }]);
  });

  it("the waits between tries stop growing at the last one", async () => {
    await beforeTheStart(9);
    await world.advanceTo(START);
    world.fault = (method, table) => method === "saveCheckpoint" && table?.tableNo === 2 && world.faults < 7;

    await world.run(() => world.faults === 1);
    const failedAt = world.clock.now();
    await world.run(() => world.faults === 7);

    // 250 + 500 + 1000 + 2000 + 5000 + 5000 after the first failure.
    expect(world.clock.now()).toBe(failedAt + 13_750);
    await world.advanceTo(failedAt + 18_750);
    expect(await world.rows(`SELECT round_no FROM cup_checkpoints WHERE table_no = 2`)).toEqual([{ round_no: 1 }]);
  });

  it("a table's result that cannot be written is tried again, and the stage ends as soon as the last result is in, without waiting for the wake loop", async () => {
    await beforeTheStart(9, 0, { wakeEveryMs: 12 * HOUR });
    await world.advanceTo(START);
    world.fault = (method) => method === "saveResult" && world.faults < 3;

    // Tables nobody plays at move in step, so more than one may end at this instant.
    await world.run(() => world.faults >= 1);
    const failedAt = world.clock.now();
    expect((await world.tables(0)).filter((row) => row.state === "complete")).toEqual([]);
    await world.run(stageOver(0));

    expect(failuresOf("result")).toHaveLength(3);
    expect(failuresOf("result")[0]).toMatch(/^\[cup\] table cup-2026-W51\/0\/[123]: result not saved \(Error 57P01\), failure 1$/u);
    const tables = await world.tables(0);
    expect(tables.map((row) => [row.state, row.round_no])).toEqual([["complete", 7], ["complete", 7], ["complete", 7]]);
    // A table is complete at the instant its match ended, whenever that was written.
    expect(Math.min(...tables.map((row) => row.completed_at!))).toBe(failedAt);
    const [heats] = await world.stages();
    expect(heats!.completed_at).toBeLessThan(START + 6 * HOUR);
    expect(heats!.completed_at).toBeGreaterThanOrEqual(Math.max(...tables.map((row) => row.completed_at!)));
    // Every seat of every table has the points of its match.
    const seats = await world.seats(0);
    expect(seats.filter((row) => row.user_id !== null).map((row) => row.place).sort()).toEqual([1, 1, 1, 2, 2, 2, 3, 3, 3]);
    expect(seats.some((row) => row.points !== 0)).toBe(true);
  });

  it("the heats end: their tables are closed, the final is drawn and opened for everyone to watch, one gap away, and each account is told where it stands", async () => {
    const { present } = await beforeTheStart(9, 0, { wakeEveryMs: 12 * HOUR });
    const clients = await world.net.connectAll(present);
    await world.advanceTo(START);

    await world.run(stageOver(0));

    const endedAt = world.clock.now();
    const [heats, final] = await world.stages();
    // The stage ended at the instant its last table did.
    expect(heats).toMatchObject({ state: "complete", completed_at: Math.max(...(await world.tables(0)).map((row) => row.completed_at!)) });
    expect(heats!.completed_at).toBe(endedAt);
    expect(final).toMatchObject({ state: "running", started_at: endedAt + GAP });
    expect(world.closed).toEqual([key(0, 1), key(0, 2), key(0, 3)]);
    const finalists = (await world.seats(1)).map((row) => row.user_id!);
    expect(world.opened.slice(3)).toEqual([
      {
        at: endedAt,
        opening: { watchers: "unlimited" },
        input: {
          cupId: CUP_ID,
          table: (await world.drawn(1))[0],
          masterSeed: await world.seed(),
          displayNames: Object.fromEntries([...finalists].sort().map((userId) => [userId, nameOf(userId)])),
          dealAttempt: 0,
          rounds: 40,
          startsAt: endedAt + GAP
        }
      }
    ]);
    expect(world.lines.at(-1)).toMatch(/^\[cup\] cup-2026-W51: stage 0 is over, 4 go on \(\d+ ms\)$/u);

    for (const client of clients) {
      const userId = client.userId!;
      const standing = (await world.service.current(userId)).me?.standing;
      // Everyone saw its heat end and close; a finalist was then sent the final's table.
      expect(client.closedTables().map((closed) => closed.stage)).toEqual([0]);
      if (finalists.includes(userId)) {
        expect(standing).toEqual({ kind: "playing", stage: 1, tableNo: 1 });
        expect(client.table()?.view).toMatchObject({ stage: 1, tableNo: 1, moment: { kind: "countdown", startsAt: endedAt + GAP } });
      } else {
        expect(standing).toEqual({ kind: "eliminated", stage: 0 });
        expect(client.table()?.view).toMatchObject({ stage: 0, moment: { kind: "over" } });
      }
    }
    // Someone who is out may watch the final.
    const out = clients.find((client) => !finalists.includes(client.userId!))!;
    expect(out.watch(key(1, 1))).toMatchObject({ ok: true });
  });

  it("the final ends: the four finalists have their places, the cup is finished and stays so, and its last table is closed", async () => {
    const { present } = await beforeTheStart(9);
    await world.advanceTo(START);
    await world.run(stageOver(0));
    const finalists = await world.net.connectAll((await world.seats(1)).map((row) => row.user_id!));

    await world.run(stageOver(1));

    const endedAt = world.clock.now();
    expect(await world.cup()).toMatchObject({ state: "finished", stage_idx: null, field_size: 9 });
    expect(world.closed.at(-1)).toEqual(key(1, 1));
    expect(world.lines.at(-1)).toMatch(/^\[cup\] cup-2026-W51: the final is over, the cup is finished \(\d+ ms\)$/u);
    const places = new Map((await world.entries()).filter((row) => row.state === "finalist").map((row) => [row.user_id, row.final_place]));
    expect([...places.values()].sort()).toEqual([1, 2, 3, 4]);
    for (const client of finalists) {
      const last = client.table()!.view;
      expect(last.moment.kind).toBe("over");
      expect(last.game.currentRound).toBe(40);
      expect(client.closedTables().map((closed) => closed.stage)).toEqual([1]);
      expect((await world.service.current(client.userId)).me?.standing).toEqual({ kind: "finalist", place: places.get(client.userId!) });
      // Who has more points in the final has the better place.
      const points = last.seats[last.you.seat].points;
      const better = finalists.filter((rival) => rival.table()!.view.seats[rival.table()!.view.you.seat].points > points).length;
      expect(places.get(client.userId!)).toBeGreaterThanOrEqual(better + 1);
    }
    expect((await world.service.current(present[0])).cup).toMatchObject({ id: CUP_ID, state: "finished" });

    // Nothing more is due for a finished cup: the loop turns, and nothing is written or said.
    const before = { cup: await world.cup(), lines: world.lines.length, opened: world.opened.length };
    await world.advanceTo(endedAt + 30 * WAKE_INTERVAL_MS);
    expect({ cup: await world.cup(), lines: world.lines.length, opened: world.opened.length }).toEqual(before);
    expect(await world.feesHeld()).toBe(9 * FEE);
  }, 120_000);

  it("the end of a stage that fails is made by the wake loop's next turn", async () => {
    await beforeTheStart(9);
    await world.advanceTo(START);
    let down = true;
    world.fault = (method) => method === "endStage" && down;

    await world.run(() => world.faults >= 1);
    const failedAt = world.clock.now();
    await world.advanceTo(failedAt + 3 * WAKE_INTERVAL_MS);
    // Every turn of the loop tried, and failed.
    expect(world.wakeFailures.length).toBeGreaterThanOrEqual(3);
    expect(world.wakeFailures).toHaveLength(world.faults);
    expect(await world.cup()).toMatchObject({ state: "running", stage_idx: 0 });
    expect(world.closed).toEqual([]);

    down = false;
    await world.advanceTo(failedAt + 4 * WAKE_INTERVAL_MS);

    expect(await world.cup()).toMatchObject({ state: "running", stage_idx: 1 });
    expect(world.closed).toHaveLength(3);
    expect((await world.stages())[0]?.completed_at).toBeGreaterThan(failedAt + 3 * WAKE_INTERVAL_MS);
    world.wakeFailures.length = 0;
  });

  it("numbers that do not match stop the cup, loudly and once: nothing is written, no table is closed, and the loop leaves it alone", async () => {
    const { absent } = await beforeTheStart(9, 1);
    await world.advanceTo(START);
    // An entry that plays and was never drawn.
    await world.rows(`UPDATE cup_entries SET state = 'playing' WHERE user_id = $1`, [absent[0]]);

    await world.run(() => world.lines.some((line) => line.includes("STOPPED")));
    const stoppedAt = world.clock.now();
    await world.advanceTo(stoppedAt + 20 * WAKE_INTERVAL_MS);

    expect(world.lines.filter((line) => line.includes("STOPPED"))).toEqual([
      `[cup] ${CUP_ID}: STOPPED, nothing was written: 5 entries play, the stage has 4. The cup stays as it is until the server is restarted.`
    ]);
    expect(await world.cup()).toMatchObject({ state: "running", stage_idx: 0 });
    expect((await world.stages()).map((row) => row.state)).toEqual(["running", "pending"]);
    expect(world.closed).toEqual([]);
    expect(world.decisions).toHaveLength(1);
    expect((await world.service.current()).cup.state).toBe("running");
  });

  it("a table that cannot be opened is said so and opened by a later turn of the loop; the others start without it", async () => {
    const { present } = await beforeTheStart(9);
    // One account still sits at a live table of something else.
    const elsewhere = world.net.open({ cupId: "another-cup", people: [present[4]!, null, null, null], startsIn: HOUR });

    await world.advanceTo(START + WAKE_INTERVAL_MS);
    expect(world.opened.map((opened) => opened.at)).toEqual([START, START]);
    const blocked = world.lines.filter((line) => line.includes("not opened"));
    expect(blocked.length).toBeGreaterThanOrEqual(1);
    expect(blocked[0]).toMatch(/^\[cup\] table cup-2026-W51\/0\/[123]: not opened \(Error\)$/u);
    const client = await world.net.connect(present[4]);
    expect(client.table()?.view.cupId).toBe("another-cup");

    world.net.tables.dispose(elsewhere);
    const said = world.lines.length;
    await world.advanceTo(START + 3 * WAKE_INTERVAL_MS);

    // It is opened with the start the database holds, like the others.
    expect(world.opened).toHaveLength(3);
    expect(client.table()?.view).toMatchObject({ cupId: CUP_ID, stage: 0, moment: { kind: "countdown", startsAt: START + GAP } });
    expect(world.lines).toHaveLength(said);
  });
});
