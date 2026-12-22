import { cup } from "@domino-poker/shared";
import { afterEach, expect, it, vi } from "vitest";

import { OPEN_RETRY_MS, TABLE_WRITE_RETRY_MS } from "../../src/cup/CupConductor.js";
import { CupInvariantError } from "../../src/cup/CupPlayStore.js";
import { WAKE_INTERVAL_MS } from "../../src/cup/mountCup.js";
import { keyedPlayers, publicKeysOf } from "./keys.js";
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

// Every test plays thousands of fake-clock steps against a real database: its real time grows with the
// machine's load, not with what it checks. vitest's 5 s default timed them out under a parallel test run.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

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
    expect(drawn).toEqual(cup.draw(seed, { index: 0, tables: 3 }, keyedPlayers(present)));
    expect(world.opened).toEqual(
      drawn.map((table) => ({
        at: START,
        opening: {},
        input: {
          cupId: CUP_ID,
          table,
          masterSeed: seed,
          displayNames: Object.fromEntries(table.seats.flatMap((seat) => (seat.kind === "user" ? [[seat.userId, nameOf(seat.userId)]] : []))),
          avatars: Object.fromEntries(table.seats.flatMap((seat) => (seat.kind === "user" ? [[seat.userId, "avatar-01"]] : []))),
          publicKeys: publicKeysOf(table.seats.flatMap((seat) => (seat.kind === "user" ? [seat.userId] : []))),
          dealAttempt: 1,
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

  it("a field of 8 is cancelled at the start and refunded in the same instant: no table is opened, every fee is back, and the view says so to everyone", async () => {
    const { present, absent } = await beforeTheStart(8, 2);
    const clients = await world.net.connectAll(present);
    expect(await world.feesHeld()).toBe(10 * FEE);

    await world.advanceTo(START);

    // The pass that cancelled the cup asked for the one that returned the fees: no turn of the loop was waited for.
    expect(world.clock.now()).toBe(START);
    expect(await world.cup()).toMatchObject({ state: "refunded", stage_idx: null, cancel_reason: "below_min_field" });
    expect(world.opened).toEqual([]);
    expect(clients.flatMap((client) => client.cupFrames())).toEqual([]);
    expect(world.lines).toEqual([
      expect.stringMatching(/^\[cup\] cup-2026-W51: cancelled at its start, below_min_field \(\d+ ms\)$/u),
      expect.stringMatching(/^\[cup\] cup-2026-W51: refunded, every fee is returned \(\d+ ms\)$/u)
    ]);
    expect(await world.feesHeld()).toBe(0);
    expect(await world.balances([...present, ...absent])).toEqual(Array.from({ length: 10 }, () => FEE));
    // Next week's cup is everyone's current cup, and the cancelled one is told beside it.
    const anyone = await world.service.current();
    expect(anyone.cup).toMatchObject({ id: "cup-2026-W52", state: "registration", entries: 0 });
    expect(anyone.last).toMatchObject({ id: CUP_ID, state: "refunded", cancelReason: "below_min_field", fieldSize: 8 });
    const mine = await world.service.current(present[0]);
    expect(mine.me).toMatchObject({ entry: null, balance: FEE, last: { kind: "refunded", amount: FEE } });
    expect(mine.me?.standing).toBeUndefined();
    expect((await world.service.current(absent[0])).me?.last).toEqual({ kind: "refunded", amount: FEE });
    // Nothing a refunded cup allows: every command is refused, and nothing is written.
    expect(await world.service.checkIn(absent[1]!, CUP_ID)).toEqual({ ok: false, code: "CUP_NOT_CURRENT" });
    expect(await world.service.withdraw(present[1]!, CUP_ID)).toEqual({ ok: false, code: "CUP_NOT_CURRENT" });
    await world.advanceTo(START + 10 * WAKE_INTERVAL_MS);
    expect(await world.feesHeld()).toBe(0);
    expect(world.lines).toHaveLength(2);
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
    // Said at the first, second and fourth failure: one that lasts is seen, and does not fill the log.
    expect(failuresOf("checkpoint")).toEqual([1, 2, 4].map((nth) => `[cup] table ${CUP_ID}/0/1: checkpoint not saved (Error 57P01), failure ${nth}`));
    // The table next to it was not held up by any of this.
    await world.run(() => other.table()?.view.game.currentRound === 2);
    expect(await world.rows(`SELECT round_no FROM cup_checkpoints WHERE table_no = 3`)).toEqual([{ round_no: 1 }]);
  });

  it("a later checkpoint that cannot be written for a while is the write's to finish: no pass takes the table for stuck", async () => {
    await beforeTheStart(9);
    await world.advanceTo(START);
    const client = await connectAt(0, 1);
    await world.run(() => client.table()?.view.game.currentRound === 2);
    // Round 1 is saved; round 2's checkpoint fails for half a minute.
    let failing = true;
    world.fault = (method, table) => failing && method === "saveCheckpoint" && table?.tableNo === 1;
    await world.run(() => world.faults === 1);
    await world.advanceTo(world.clock.now() + 30_000);
    failing = false;
    await world.run(() => client.table()?.view.game.currentRound === 3);

    expect(world.lines.filter((line) => line.includes("stuck"))).toEqual([]);
    expect(await world.rows(`SELECT round_no FROM cup_checkpoints WHERE table_no = 1`)).toEqual([{ round_no: 2 }]);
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

    // Three writes failed. Which tables they were depends on the seed (a table may end alone and fail all three);
    // a table's failures are said at its 1st and 2nd, not its 3rd, so there are two or three lines.
    expect(world.faults).toBe(3);
    expect(failuresOf("result").length).toBeGreaterThanOrEqual(2);
    expect(failuresOf("result").every((line) => /failure [12]$/u.test(line))).toBe(true);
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
          avatars: Object.fromEntries([...finalists].sort().map((userId) => [userId, "avatar-01"])),
          publicKeys: publicKeysOf(finalists),
          dealAttempt: 1,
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

  it("the final ends: the four finalists have their places and, in the same instant, their prizes; the cup is paid and stays so, and its last table is closed", async () => {
    const { present } = await beforeTheStart(9);
    await world.advanceTo(START);
    await world.run(stageOver(0));
    const finalists = await world.net.connectAll((await world.seats(1)).map((row) => row.user_id!));

    await world.run(stageOver(1));

    const endedAt = world.clock.now();
    // The pass that ended the final asked for the one that paid: no turn of the loop was waited for.
    await world.settle();
    expect(world.clock.now()).toBe(endedAt);
    expect(await world.cup()).toMatchObject({ state: "paid", stage_idx: null, field_size: 9 });
    expect(world.closed.at(-1)).toEqual(key(1, 1));
    expect(world.lines.slice(-2)).toEqual([
      expect.stringMatching(/^\[cup\] cup-2026-W51: the final is over, the cup is finished \(\d+ ms\)$/u),
      expect.stringMatching(/^\[cup\] cup-2026-W51: paid, a pool of 380000 to its four finalists \(\d+ ms\)$/u)
    ]);
    const places = new Map((await world.entries()).filter((row) => row.state === "finalist").map((row) => [row.user_id, row.final_place]));
    expect([...places.values()].sort()).toEqual([1, 2, 3, 4]);
    // Nine fees and the guarantee, split 50, 25, 15 and 10 of a hundred.
    const prizeOf = [0, 190_000, 95_000, 57_000, 38_000];
    for (const client of finalists) {
      const last = client.table()!.view;
      expect(last.moment.kind).toBe("over");
      expect(last.game.currentRound).toBe(40);
      expect(client.closedTables().map((closed) => closed.stage)).toEqual([1]);
      const place = places.get(client.userId!)!;
      expect((await world.service.current(client.userId)).me).toMatchObject({ entry: null, balance: prizeOf[place], last: { kind: "finalist", place, prize: prizeOf[place] } });
      // Who has more points in the final has the better place.
      const points = last.seats[last.you.seat].points;
      const better = finalists.filter((rival) => rival.table()!.view.seats[rival.table()!.view.you.seat].points > points).length;
      expect(places.get(client.userId!)).toBeGreaterThanOrEqual(better + 1);
    }
    // Next week's cup, there since this one started, is the current cup now; this one is told beside it.
    const told = await world.service.current(present[0]);
    expect(told.cup).toMatchObject({ id: "cup-2026-W52", state: "registration" });
    expect(told.last).toMatchObject({ id: CUP_ID, state: "paid", fieldSize: 9, prizePool: 380_000 });
    expect((told.last as cup.SettledCup & { state: "paid" }).places.map((place) => [place.place, place.prize])).toEqual([1, 2, 3, 4].map((place) => [place, prizeOf[place]]));

    // Nothing more is due for a paid cup: the loop turns, and nothing is written or said.
    const before = { cup: await world.cup(), lines: world.lines.length, opened: world.opened.length, ledger: await world.ledger() };
    await world.advanceTo(endedAt + 30 * WAKE_INTERVAL_MS);
    expect({ cup: await world.cup(), lines: world.lines.length, opened: world.opened.length, ledger: await world.ledger() }).toEqual(before);
    // The cup holds the nine fees for good: they are in the prizes.
    expect(await world.feesHeld()).toBe(9 * FEE);
    expect(before.ledger.filter((row) => row.reason === "cup_prize").reduce((sum, row) => sum + row.delta, 0)).toBe(380_000);
  }, 120_000);

  it("a stage that is not drawn yet plays as many rounds as its row holds when it is drawn: a final of one round ends the cup", async () => {
    await beforeTheStart(9);
    await world.advanceTo(START);
    // What `npm run cup:short` does in the test environment, and nothing in the server.
    await world.rows(`UPDATE cup_stages SET rounds = 1 WHERE cup_id = $1 AND state = 'pending'`, [CUP_ID]);

    await world.run(stageOver(1));
    await world.settle();

    expect(world.opened.map((table) => [table.input.table.stage, table.input.rounds])).toEqual([
      [0, 7],
      [0, 7],
      [0, 7],
      [1, 1]
    ]);
    expect((await world.tables()).map((row) => [row.stage_idx, row.state, row.round_no])).toEqual([
      [0, "complete", 7],
      [0, "complete", 7],
      [0, "complete", 7],
      [1, "complete", 1]
    ]);
    expect(await world.cup()).toMatchObject({ state: "paid", field_size: 9 });
    expect((await world.entries()).filter((row) => row.state === "finalist").map((row) => row.final_place).sort()).toEqual([1, 2, 3, 4]);
  }, 60_000);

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

  it("a cup whose payout fails does not hold up another cup's start: the pass goes on, fails with that error when all have had their turn, and the next pass pays", async () => {
    // No turn of the loop comes by itself here: each pass is asked for below.
    world = await PlayWorld.open({ wakeEveryMs: 10_000 * HOUR });
    await world.finishedCup(9, 2);
    // A second cup in play, as only the rows can make one today: checked in by nine, and its start, which is now, a minute after the first cup's.
    const next = "cup-2026-W52";
    const now = world.clock.now();
    await world.rows(`UPDATE cups SET starts_at = $2 WHERE id = $1`, [CUP_ID, now - 60_000]);
    const field = (await world.entries()).filter((row) => row.state !== "no_show").map((row) => row.user_id);
    await world.rows(
      `INSERT INTO cups (id, game, local_start, tz, starts_at, state, rev, entry_fee, guarantee, seed, seed_commit, cancel_reason)
       VALUES ($1, 'poker', '2026-12-26T10:00', 'Europe/Riga', $2, 'check_in', 1, $3, 0, $4, $5, NULL)`,
      [next, now, FEE, "ab".repeat(32), "cd".repeat(32)]
    );
    await world.rows(`INSERT INTO cup_entries (cup_id, user_id, attempt, state) SELECT $1, id, 1, 'checked_in' FROM UNNEST($2::text[]) AS id`, [next, field]);
    const second = async (): Promise<unknown> => (await world.rows(`SELECT state, rev, stage_idx, field_size FROM cups WHERE id = $1`, [next]))[0];
    expect([(await world.cup()).state, await second()]).toEqual(["finished", { state: "check_in", rev: 1, stage_idx: null, field_size: null }]);
    let down = true;
    world.fault = (method) => method === "settle" && down;

    const failed: unknown = await world.conductor.conduct().then(
      () => undefined,
      (error: unknown) => error
    );

    // The first cup's failure, an ordinary one: thrown, after the second cup had its turn in the same pass.
    expect(failed).toBeInstanceOf(Error);
    expect(failed).not.toBeInstanceOf(CupInvariantError);
    expect(world.faults).toBe(1);
    expect(await world.cup()).toMatchObject({ state: "finished", rev: 4 });
    expect(await second()).toEqual({ state: "running", rev: 2, stage_idx: 0, field_size: 9 });
    expect(world.opened.map((table) => table.input.cupId)).toEqual([next, next, next]);
    expect(world.lines).toEqual([expect.stringContaining(`[cup] ${next}: started with a field of 9, 0 did not check in`)]);
    expect((await world.ledger()).filter((row) => row.reason === "cup_prize")).toEqual([]);

    down = false;
    await world.conductor.conduct();
    await world.settle();

    expect(await world.cup()).toMatchObject({ state: "paid", rev: 5 });
    expect((await world.ledger()).filter((row) => row.reason === "cup_prize")).toHaveLength(4);
    expect(world.lines.slice(1)).toEqual([expect.stringContaining(`[cup] ${CUP_ID}: paid, a pool of 420000 to its four finalists`)]);
    expect(await second()).toMatchObject({ state: "running", rev: 2 });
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
      `[cup] ${CUP_ID}: STOPPED, nothing was written: 5 entries play, the stage has 4. The cup stays as it is until someone has looked.`
    ]);
    expect(await world.cup()).toMatchObject({ state: "running", stage_idx: 0 });
    expect((await world.stages()).map((row) => row.state)).toEqual(["running", "pending"]);
    expect(world.closed).toEqual([]);
    expect(world.decisions).toHaveLength(1);
    expect((await world.service.current()).cup.state).toBe("running");
  });

  it("a field of 256: the start, the first table message and the end of the heats each come well inside a second or two of real time", async () => {
    world = await PlayWorld.open({ wakeEveryMs: 12 * HOUR });
    const { present } = await world.seedEntries(256);
    const clients = await world.net.connectAll(present);
    // The real instant the first frame is handed to a connection after this point.
    let firstFrameAt: number | undefined;
    const { sent } = world.net;
    const record = sent.push.bind(sent);
    sent.push = (...frames) => {
      firstFrameAt ??= performance.now();
      return record(...frames);
    };
    const tookOf = (line: string | undefined): number => Number(/\((\d+) ms\)$/u.exec(line ?? "")?.[1]);

    // The start instant comes: one wake starts the cup, reads its stage back and opens 64 tables.
    const startInstant = performance.now();
    await world.advanceTo(START);
    const wholePass = performance.now() - startInstant;

    expect(world.opened).toHaveLength(64);
    expect(world.lines).toEqual([expect.stringContaining("started with a field of 256, 0 did not check in")]);
    expect(clients.every((client) => client.table()?.view.moment.kind === "countdown")).toBe(true);
    const start = tookOf(world.lines.find((line) => line.includes("started with a field of 256")));
    const firstFrame = firstFrameAt! - startInstant;
    expect(start).toBeLessThan(2_000);
    expect(firstFrame).toBeLessThan(2_000);
    expect(wholePass).toBeLessThan(3_000);

    // Nobody stays to play: 64 tables of autopilots, and the heats end.
    clients.forEach((client) => client.drop());
    await world.run(stageOver(0));
    const end = tookOf(world.lines.find((line) => line.includes("stage 0 is over, 64 go on")));
    expect(end).toBeLessThan(2_000);
    expect(await world.cup()).toMatchObject({ state: "running", stage_idx: 1, field_size: 256 });
    expect(world.opened.slice(64).map((opened) => opened.input.table.seats.every((seat) => seat.kind === "user"))).toEqual(Array.from({ length: 16 }, () => true));
    console.info(`[cup measure] field 256: ${JSON.stringify({ startMs: start, firstFrameMs: Math.round(firstFrame), wholePassMs: Math.round(wholePass), endOfHeatsMs: end })}`);
  }, 120_000);

  it("another process starts the cup first: this one writes nothing and says nothing, and, as the one that conducts, opens the tables that one drew", async () => {
    await beforeTheStart(9);
    const other = world.anotherStore().play;
    let raced = false;
    world.before = async (method) => {
      if (method === "start" && !raced) {
        raced = true;
        await other.start({ cupId: CUP_ID, rev: 1, decide: (facts) => cup.decideStart({ ...facts, now: START }) });
      }
    };

    await world.advanceTo(START + 2 * WAKE_INTERVAL_MS);

    expect(await world.cup()).toMatchObject({ state: "running", rev: 2, stage_idx: 0 });
    expect(world.decisions).toEqual([]);
    expect(world.lines).toEqual([]);
    expect(world.opened.map((opened) => [opened.input.table.tableNo, opened.input.dealAttempt, opened.input.startsAt])).toEqual([1, 2, 3].map((tableNo) => [tableNo, 1, START + GAP]));
  });

  it("another process ends the stage first: this one writes nothing more, closes the heats it hosts and opens the final", async () => {
    await beforeTheStart(9);
    await world.advanceTo(START);
    const other = world.anotherStore().play;
    let raced = false;
    world.before = async (method) => {
      if (method === "endStage" && !raced) {
        raced = true;
        const now = world.clock.now();
        await other.endStage({ cupId: CUP_ID, rev: 2, stage: 0, at: now, decide: (facts) => cup.decideStageEnd({ ...facts, now }) });
      }
    };

    await world.run(() => raced);
    await world.advanceTo(world.clock.now() + 2 * WAKE_INTERVAL_MS);

    expect(await world.cup()).toMatchObject({ state: "running", rev: 3, stage_idx: 1 });
    expect(world.decisions).toHaveLength(1);
    expect(world.lines).toHaveLength(1);
    expect(world.closed).toEqual([key(0, 1), key(0, 2), key(0, 3)]);
    expect(world.opened.map((opened) => [opened.input.table.stage, opened.opening])).toEqual([
      [0, {}],
      [0, {}],
      [0, {}],
      [1, { watchers: "unlimited" }]
    ]);
  });

  it("registration's part of a wake fails: the conductor's part is still done", async () => {
    await beforeTheStart(9);
    world.fault = (method) => method === "unsettled";

    await world.advanceTo(START);

    expect(await world.cup()).toMatchObject({ state: "running", stage_idx: 0 });
    expect(world.opened).toHaveLength(3);
    expect(world.wakeFailures.length).toBeGreaterThan(0);
    world.wakeFailures.length = 0;
  });

  it("two cups that play at once: the end of a stage closes the tables of its own cup only", async () => {
    await beforeTheStart(9);
    await world.advanceTo(START);
    // Next week's cup is there by now. It is brought to its own start a few seconds from here, with a field of its own.
    const [later] = await world.rows<{ id: string }>(`SELECT id FROM cups WHERE id <> $1`, [CUP_ID]);
    const others = Array.from({ length: 9 }, (_unused, index) => `d00${index + 1}`);
    await world.rows(`INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at)
                      SELECT id, 'Name of ' || id, id, 'scrypt$fake', 'avatar-01', 1, 1 FROM UNNEST($1::text[]) AS id`, [others]);
    await world.rows(`INSERT INTO cup_entries (cup_id, user_id, attempt, state) SELECT $1, id, 1, 'checked_in' FROM UNNEST($2::text[]) AS id`, [later!.id, others]);
    await world.rows(`UPDATE cups SET state = 'check_in', rev = 1, starts_at = $2, seed = $3, seed_commit = $3 WHERE id = $1`, [later!.id, START + 5_000, "ab".repeat(32)]);
    await world.advanceTo(START + 5_000 + WAKE_INTERVAL_MS);
    expect(world.opened.map((table) => table.input.cupId)).toEqual([CUP_ID, CUP_ID, CUP_ID, later!.id, later!.id, later!.id]);

    await world.run(() => world.closed.length > 0);

    expect(world.closed).toEqual([1, 2, 3].map((tableNo) => ({ cupId: CUP_ID, stage: 0, tableNo })));
  }, 20_000);

  it("the registry fails when it is told a checkpoint is saved: it is logged by its kind, the other tables play on, and the stuck one is moved on by a later pass", async () => {
    await beforeTheStart(9);
    await world.advanceTo(START);
    const other = await connectAt(0, 3);
    const stuck = await connectAt(0, 1);
    let failed = 0;
    world.tablesFault = (table) => table.tableNo === 1 && (failed += 1) === 1;

    await world.run(() => other.table()?.view.game.currentRound === 2);

    expect(failed).toBe(1);
    expect(world.lines.filter((line) => line.includes("after its"))).toEqual(["[cup] table cup-2026-W51/0/1: after its checkpoint was saved (TypeError)"]);

    // Its next round is dealt once a pass finds it waiting past the margin for a checkpoint that is saved.
    await world.run(() => stuck.table()?.view.game.currentRound === 2);
    expect(world.lines.filter((line) => line.includes("stuck"))).toEqual([
      expect.stringMatching(/^\[cup\] table cup-2026-W51\/0\/1: stuck \d+ s past its checkpoint, moved on$/u)
    ]);
  });

  it("a table that cannot be moved on is tried on every pass and said once", async () => {
    await beforeTheStart(9);
    await world.advanceTo(START);
    world.tablesFault = (table) => table.tableNo === 1;
    await world.run(() => world.lines.some((line) => line.includes("could not be moved on")));
    await world.advanceTo(world.clock.now() + 30 * WAKE_INTERVAL_MS);

    expect(world.lines.filter((line) => line.includes("/0/1:"))).toEqual([
      "[cup] table cup-2026-W51/0/1: after its checkpoint was saved (TypeError)",
      expect.stringMatching(/^\[cup\] table cup-2026-W51\/0\/1: stuck \d+ s past its checkpoint, moved on$/u),
      "[cup] table cup-2026-W51/0/1: could not be moved on (TypeError)"
    ]);
  });

  it("a conductor that is stopped leaves no timer behind: not the hint at the start, and not a failed write's next try", async () => {
    await beforeTheStart(9);
    // The loop's tick and the hint at the start instant.
    expect(world.clock.pendingTimers()).toBe(2);
    await world.stopCup();
    expect(world.clock.pendingTimers()).toBe(1);
  });

  it("a write that waits for its next try when the conductor is stopped is not tried again", async () => {
    await beforeTheStart(9);
    await world.advanceTo(START);
    world.fault = (method) => method === "saveCheckpoint";
    await world.run(() => world.faults >= 1);
    const faults = world.faults;

    await world.stopCup();
    world.net.tables.stop();

    expect(world.clock.pendingTimers()).toBe(1);
    await world.advanceTo(world.clock.now() + 60_000);
    expect(world.faults).toBe(faults);
  });

  it("a write that fails while the conductor is being stopped is not said and not tried again", async () => {
    await beforeTheStart(9);
    await world.advanceTo(START);
    world.fault = (method) => {
      if (method !== "saveCheckpoint") return false;
      world.conductor.stop();
      return true;
    };
    await world.run(() => world.faults >= 1);
    const faults = world.faults;

    await world.stopCup();
    world.net.tables.stop();
    await world.advanceTo(world.clock.now() + 60_000);

    expect(failuresOf("checkpoint")).toEqual([]);
    expect(world.faults).toBe(faults);
    expect(world.clock.pendingTimers()).toBe(1);
  });

  it("stopping the cup waits for a write that is under way", async () => {
    await beforeTheStart(9);
    await world.advanceTo(START);
    const order: string[] = [];
    let stopping: Promise<void> | undefined;
    world.before = async (method) => {
      if (method !== "saveCheckpoint" || stopping !== undefined) return;
      stopping = world.stopCup().then(() => {
        order.push("stopped");
      });
      await new Promise((resolve) => setTimeout(resolve, 50));
      order.push("the write goes on");
    };

    await world.run(() => stopping !== undefined);
    await stopping;

    expect(order).toEqual(["the write goes on", "stopped"]);
  });

  it("a table that cannot be opened is said so and opened by a later turn of the loop; the others start without it", async () => {
    const { present } = await beforeTheStart(9);
    // One account still sits at a live table of something else.
    const elsewhere = world.net.open({ cupId: "another-cup", people: [present[4]!, null, null, null], startsIn: HOUR });

    // A minute of failures: tried again 2, 4, 8 and 16 s after a failure, and said at the 1st, 2nd and 4th.
    await world.advanceTo(START + 60_000);
    expect(world.opened.map((opened) => opened.at)).toEqual([START, START]);
    const blocked = world.lines.filter((line) => line.includes("not opened"));
    const blockedNo = Number(/\/0\/([123]):/u.exec(blocked[0]!)?.[1]);
    expect(blocked).toEqual([1, 2, 4].map((nth) => `[cup] table ${CUP_ID}/0/${blockedNo}: not opened (Error), failure ${nth}`));
    const client = await world.net.connect(present[4]);
    expect(client.table()?.view.cupId).toBe("another-cup");
    // Each try claimed the table anew: a deal attempt a try took is never dealt by a later one.
    const [{ deal_attempt: claimed }] = (await world.rows(`SELECT deal_attempt FROM cup_tables WHERE table_no = $1`, [blockedNo])) as [{ deal_attempt: number }];
    expect(claimed).toBe(5);

    world.net.tables.dispose(elsewhere);
    const said = world.lines.length;
    await world.advanceTo(START + 60_000 + OPEN_RETRY_MS.last);

    // The stage's start has passed while this server conducted: the table is dealt at once, with the stage's start,
    // as one that was dealt before. (A claim that was never dealt cannot be told from one that was.)
    expect(world.opened).toHaveLength(3);
    const late = world.opened[2]!;
    expect(late.input).toMatchObject({ table: { tableNo: blockedNo }, dealAttempt: 6, startsAt: START + GAP });
    expect(late.opening).toEqual({ openedBefore: true });
    expect(client.table()?.view).toMatchObject({ cupId: CUP_ID, stage: 0 });
    expect(client.table()?.view.moment.kind).not.toBe("countdown");
    expect(world.lines.slice(said)).toEqual([`[cup] table ${CUP_ID}/0/${blockedNo}: opened again, round 1 dealt anew, deal attempt 6`]);
  });

  it("a table that can be opened again before the stage's start keeps its countdown to that start", async () => {
    const { present } = await beforeTheStart(9);
    const elsewhere = world.net.open({ cupId: "another-cup", people: [present[4]!, null, null, null], startsIn: HOUR });
    await world.advanceTo(START + 20_000);
    world.net.tables.dispose(elsewhere);
    await world.advanceTo(START + 40_000);

    expect(world.opened).toHaveLength(3);
    const late = world.opened[2]!;
    expect(late.input.startsAt).toBe(START + GAP);
    const client = await world.net.connect(present[4]);
    expect(client.table()?.view).toMatchObject({ cupId: CUP_ID, stage: 0, moment: { kind: "countdown", startsAt: START + GAP } });
  });
});
