import { createHash } from "node:crypto";

import { cup } from "@domino-poker/shared";
import { afterEach, expect, it, vi } from "vitest";

import { keyedPlayers, publicKeyOf } from "./keys.js";
import { keyOf, type Client, type TableMessage } from "./netWorld.js";
import { describeIfPostgres } from "./pgSchema.js";
import { Crash, CUP_ID, FEE, nameOf, PlayWorld, START, type SeatDbRow } from "./playWorld.js";
import { lookAtEverything } from "./secrecy.js";

// Plays many fake-clock steps against a real database: vitest's 5 s default times it out on a loaded machine.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

/**
 * Whole cups, from registration to the payout (or the refund), as the server
 * runs them: the real service, conductor, wake loop and store on PostgreSQL, the
 * real tables behind the real gateway, a clock the test moves. Nobody here
 * calls a transition or helps a table: accounts register, check in, connect,
 * play, stall, leave and come back, each by what the seed gives it, and at the
 * end the test reads the rows, the views and every frame that was sent.
 */

type Behaviour = "ghost" | "plays" | "stalls" | "drops" | "second_device";

const TABLE_FRAME = '{"type":"CUP_TABLE",';
const MINUTE = 60_000;

/** A number in [0, 1) that depends on nothing but its words. */
function chance(...words: readonly (string | number)[]): number {
  return createHash("sha256").update(words.join("|")).digest().readUInt32BE(0) / 2 ** 32;
}

/** One account of the field: what it does is fixed by the seed before the cup starts. */
class Actor {
  /** Its live connections, the one it plays through last. */
  conns: Client[] = [];
  moves = 0;
  /** When it comes back, while it is away. */
  backAt: number | undefined;
  leftAndCameBack = false;
  private read = 0;
  private last: TableMessage | undefined;

  constructor(
    readonly userId: string,
    readonly behaviour: Behaviour,
    /** How many moves it makes before it leaves, or opens its second device. */
    private readonly after: number
  ) {}

  /** The last table message its playing connection was sent, read without looking at old frames again. */
  private view(): TableMessage["view"] | undefined {
    const client = this.conns.at(-1);
    if (client === undefined) return undefined;
    let found: string | undefined;
    for (; this.read < client.frames.length; this.read += 1) {
      const frame = client.frames[this.read]!;
      if (frame.startsWith(TABLE_FRAME)) found = frame;
    }
    if (found !== undefined) this.last = JSON.parse(found) as TableMessage;
    return this.last?.view;
  }

  /** Does what it would do at this instant. Returns whether it did anything. */
  async act(world: PlayWorld): Promise<boolean> {
    if (this.backAt !== undefined) {
      if (world.clock.now() < this.backAt) return false;
      this.backAt = undefined;
      this.read = 0;
      this.last = undefined;
      this.conns = [await world.net.connect(this.userId)];
      const view = this.view();
      // Its seat may be on autopilot by now: it says it is back, as a client does.
      if (view !== undefined && view.moment.kind !== "over") this.conns[0]!.resume(keyOf(view));
      this.leftAndCameBack = true;
      return true;
    }
    if (this.behaviour === "ghost" || this.behaviour === "stalls") return false;
    const view = this.view();
    if (view === undefined || view.game.turnId === undefined || view.game.currentPlayerIndex !== view.you.seat) return false;
    if (!this.conns.at(-1)!.act()) return false;
    this.moves += 1;
    if (this.moves === this.after && this.behaviour === "drops") {
      this.conns.forEach((client) => client.drop());
      this.conns = [];
      // Away for longer than the move clock, so the autopilot plays for it meanwhile.
      this.backAt = world.clock.now() + 2 * cup.CUP_CONFIG.moveClockMs + 5_000;
    }
    if (this.moves === this.after && this.behaviour === "second_device") {
      this.read = 0;
      this.conns.push(await world.net.connect(this.userId));
    }
    return true;
  }
}

interface Simulated {
  readonly present: string[];
  readonly absent: string[];
  readonly actors: Actor[];
  /** Connections that only watch: one for each table that was watched. */
  readonly watchers: Client[];
  /** How many fake milliseconds after the start instant the first table message was sent. */
  readonly firstFrameLateMs: number | undefined;
  /** What everyone, and one account of the field, was told of the cup while it was not over yet: answers as they would be sent. */
  readonly toldBeforeOver: string[];
  /** How many server processes died on the way (`diesAfterEverySettlementWrite`). */
  readonly deaths: number;
  readonly crashes: Crashes;
  readonly realMs: number;
}

interface SimOptions {
  /** How many of the field connect at all; the rest never show up at their tables. */
  readonly connected: number;
  /** One table in this many is watched by an account outside the cup; the final always is. */
  readonly watchEvery: number;
  /** How often a write of the cup fails, per call. */
  readonly faultRate?: number;
  /** How many times the ledger refuses each account's prize before it takes it. */
  readonly prizeRefusals?: number;
  /** The server dies right after every single write of the settlement, and a new one starts. */
  readonly diesAfterEverySettlementWrite?: boolean;
  /** The server crashes at each of these points, in this order, and a new one starts after a downtime the seed picks. */
  readonly crashes?: readonly CrashPoint[];
  /** How long the server stays down after each crash, in order; the seed picks up to 3 minutes for one not given. */
  readonly downMs?: readonly number[];
  /** A second server conducts on the same database at every step, and must never get to conduct while the first lives. */
  readonly secondServer?: boolean;
}

/**
 * Where a server crashes. countdown: in the heats' countdown. mid_round: in
 * the middle of a round's play, at a table that has a checkpoint saved, so a
 * table is rebuilt from it. checkpoint: a round has ended, its checkpoint
 * not written. stage_end: the end of a stage is committed, the next stage's
 * tables not opened. settlement: right after the first write of the payout.
 */
type CrashPoint = "countdown" | "mid_round" | "checkpoint" | "stage_end" | "settlement";

/** What the crashes of one cup showed. */
interface Crashes {
  /** The points the server crashed at, in order. */
  readonly at: CrashPoint[];
  /** Each table's checkpoint as the database held it at a crash, by "stage/table", for every crash. */
  readonly saved: Map<string, string>[];
  /** How many tables were opened again from a checkpoint, each from exactly what was saved. */
  restoredExactly: number;
}

/** Each part is a test file of its own (`cupSimulation.<part>.integration.test.ts`): the files run side by side, the cups of one file after one another. */
type Part = "fields" | "largeFields" | "payouts" | "crashes";

/** How many play, how many do not check in, and what happens to them. */
const FIELDS: Record<Part, readonly [number, number, SimOptions][]> = {
  fields: [
    [9, 2, { connected: 9, watchEvery: 1 }],
    [16, 1, { connected: 16, watchEvery: 1, faultRate: 0.03 }],
    [17, 3, { connected: 17, watchEvery: 1 }]
  ],
  largeFields: [
    [40, 2, { connected: 16, watchEvery: 3, faultRate: 0.02 }],
    [65, 4, { connected: 16, watchEvery: 4 }]
  ],
  payouts: [
    // The ledger refuses every finalist's prize twice before it takes it.
    [12, 1, { connected: 12, watchEvery: 2, prizeRefusals: 2 }],
    // The server dies right after every write of the payout, five times, and a new one goes on.
    [10, 1, { connected: 10, watchEvery: 2, diesAfterEverySettlementWrite: true }],
    // A second server conducts at every step of a whole cup and never gets to.
    [9, 1, { connected: 9, watchEvery: 2, secondServer: true }],
    // The smallest cup that crashes at every kind of point; `crashes` has the larger ones.
    [9, 2, { connected: 9, watchEvery: 1, crashes: ["countdown", "mid_round", "checkpoint", "stage_end", "mid_round", "settlement"] }]
  ],
  // The server crashes at every kind of point, several times a cup, and a new one goes on from the database alone.
  crashes: [
    [17, 3, { connected: 17, watchEvery: 2, crashes: ["countdown", "checkpoint", "mid_round", "stage_end", "checkpoint", "mid_round", "settlement"] }],
    [40, 2, { connected: 16, watchEvery: 3, crashes: ["mid_round", "checkpoint", "stage_end", "mid_round", "stage_end", "checkpoint", "settlement"] }]
  ]
};

export const wholeCups = (part: Part) => describeIfPostgres(`Weekly Cup: whole cups, simulated (real PostgreSQL, real tables behind the real gateway, fake clock): ${part}`, () => {
  let world: PlayWorld;

  afterEach(async () => {
    await world.close();
  });

  async function simulate(n: number, noShows: number, options: SimOptions): Promise<Simulated> {
    const began = performance.now();
    const seed = Uint8Array.from({ length: 32 }, (_unused, index) => (index * 29 + n) & 0xff);
    world = await PlayWorld.open({ seed });
    const ids = await world.addAccounts(n + noShows);
    // Who does not check in is decided by the seed, like everything else.
    const order = [...ids].sort((a, b) => chance(n, "order", a) - chance(n, "order", b));
    const absent = order.slice(0, noShows).sort();
    const present = order.slice(noShows).sort();
    await world.toTheStart(present, absent);

    const kinds: Behaviour[] = ["plays", "plays", "plays", "stalls", "drops", "second_device"];
    // The seed puts the field in a line: the first `connected` of it take the kinds in turn, the rest never show up.
    const line = [...present].sort((a, b) => chance(n, "line", a) - chance(n, "line", b));
    const actors = present.map((userId) => {
      const place = line.indexOf(userId);
      const behaviour = place < options.connected ? kinds[place % kinds.length]! : "ghost";
      return new Actor(userId, behaviour, 3 + Math.floor(chance(n, "after", userId) * 30));
    });
    for (const actor of actors) {
      if (actor.behaviour !== "ghost") actor.conns = [await world.net.connect(actor.userId)];
    }
    const rate = options.faultRate ?? 0;
    let calls = 0;
    // Which calls fail follows from their number, so a cup without donations does not count the look for them.
    world.fault = (method) => rate > 0 && method !== "unsettledDonations" && chance(n, "fault", method, (calls += 1)) < rate;
    const refused = new Map<string, number>();
    world.moneyFault = (method, userId) => {
      if (method !== "creditCupPrize" || (refused.get(userId) ?? 0) >= (options.prizeRefusals ?? 0)) return false;
      refused.set(userId, (refused.get(userId) ?? 0) + 1);
      return true;
    };
    if (options.diesAfterEverySettlementWrite === true) world.dieAfter(1);
    let deaths = 0;
    const toldBeforeOver: string[] = [];

    // ---- crashes, at the points the options name, in order ----
    const crashes: Crashes = { at: [], saved: [], restoredExactly: 0 };
    const plan = [...(options.crashes ?? [])];
    /** The first table opened after each crash, and what the database held then. */
    const restarts: { readonly from: number; readonly saved: Map<string, string> }[] = [];
    let crashing = false;
    let advancesSeen = 0;
    let upSince = START;
    const advances = (): number => world.decisions.filter((decision) => decision.kind === "advance").length;
    const die = (point: CrashPoint): void => {
      plan.shift();
      crashes.at.push(point);
      crashing = true;
      // At the payout the server dies right after its first write; anywhere else, now.
      world.dieAfter(point === "settlement" ? 1 : 0);
    };
    world.before = async (method) => {
      if (crashing) return;
      if (plan[0] === "checkpoint" && method === "saveCheckpoint") die("checkpoint");
      else if (plan[0] === "stage_end" && method === "stageToOpen" && advances() > advancesSeen) {
        advancesSeen = advances();
        die("stage_end");
      } else if (plan[0] === "settlement" && method === "settle") die("settlement");
    };
    const savedCheckpoints = async (): Promise<Map<string, string>> =>
      new Map(
        (await world.rows<{ stage_idx: number; table_no: number; state_json: string }>(`SELECT stage_idx, table_no, state_json FROM cup_checkpoints WHERE cup_id = $1`, [CUP_ID])).map(
          (row) => [`${row.stage_idx}/${row.table_no}`, row.state_json] as const
        )
      );
    /** Whether a table this process has open holds a checkpoint: a crash now leaves a round to rebuild from. */
    const anOpenTableIsSaved = async (): Promise<boolean> => {
      const closed = new Set(world.closed.map((key) => `${key.stage}/${key.tableNo}`));
      const open = world.opened.slice(restarts.at(-1)?.from ?? 0).map((opened) => `${opened.input.table.stage}/${opened.input.table.tableNo}`);
      const saved = await savedCheckpoints();
      return open.some((key) => !closed.has(key) && saved.has(key));
    };
    /** Crashes by the clock, and the next process after any crash. */
    const crashOrRestart = async (): Promise<void> => {
      const now = world.clock.now();
      if (!crashing && plan[0] === "countdown") {
        if (now >= START + 20_000 && now < START + cup.CUP_CONFIG.gapMs) die("countdown");
        else if (now >= START + cup.CUP_CONFIG.gapMs) plan.shift();
      }
      // After the last stage began, no stage ends any more.
      if (!crashing && plan[0] === "stage_end" && advances() >= cup.plan(n).length - 1) plan.shift();
      // Mid-round is after a round of an open table was saved: what it crashes is a round in play with a checkpoint behind it.
      // The seed picks the moment by the time since the start, so the hour the cup starts at does not move it.
      if (!crashing && plan[0] === "mid_round" && state === "running" && now > upSince + 30_000 && chance(n, "mid", now - START) < 0.02 && (await anOpenTableIsSaved())) {
        die("mid_round");
      }
      if (!crashing || !world.isDead) return;
      crashing = false;
      // Whatever the dead one still tried failed because it was dead, and for no other reason.
      expect(world.wakeFailures.every((error) => error instanceof Crash)).toBe(true);
      world.wakeFailures.length = 0;
      await world.crash();
      const saved = await savedCheckpoints();
      crashes.saved.push(saved);
      restarts.push({ from: world.opened.length, saved });
      world.clock.advance(options.downMs?.[crashes.at.length - 1] ?? Math.floor(1_000 + chance(n, "down", crashes.at.length) * 3 * MINUTE));
      upSince = world.clock.now();
      await world.startAgain();
      lastLook = -1;
    };
    const second = options.secondServer === true ? world.anotherProcess("second") : undefined;

    const watchers: Client[] = [];
    let seen = 0;
    const everyoneActs = async (): Promise<void> => {
      // A table that was just opened may get its watcher.
      for (; seen < world.opened.length; seen += 1) {
        const { input, opening } = world.opened[seen]!;
        const isFinal = opening?.watchers === "unlimited";
        if (isFinal || (input.table.stage * 7 + input.table.tableNo) % options.watchEvery === 0) {
          const watcher = await world.net.connect(`watcher-${input.table.stage}-${input.table.tableNo}`);
          expect(watcher.watch({ cupId: input.cupId, stage: input.table.stage, tableNo: input.table.tableNo })).toMatchObject({ ok: true });
          watchers.push(watcher);
        }
      }
      for (let acted = true; acted; ) {
        acted = false;
        for (const actor of actors) {
          if (await actor.act(world)) acted = true;
        }
      }
    };
    let state = "check_in";
    const over = (): boolean => state === "paid" || state === "refunded";
    /** What the cup's route answers at this instant, to anyone and to one account of the field. */
    const asked = async (): Promise<string[]> => [JSON.stringify(await world.service.current()), JSON.stringify(await world.service.current(present[0]))];
    // A millisecond before the start: the seed is in the cup's row, and the cup is far from over.
    toldBeforeOver.push(...(await asked()));
    let lastLook = 0;
    await world.run(over, async () => {
      await everyoneActs();
      await crashOrRestart();
      if (second !== undefined) {
        // The second server tries to conduct at every step: while the first lives, the lease keeps it out.
        await second.conductor.conduct();
        expect(second.opened).toEqual([]);
      }
      if (world.isDead && !crashing) {
        // The server died right after a write of the settlement. The one that starts in its place dies after its first, too.
        deaths += 1;
        // Whatever the dead one still tried failed because it was dead, and for no other reason.
        expect(world.wakeFailures.every((error) => error instanceof Crash)).toBe(true);
        world.wakeFailures.length = 0;
        await world.restart(1);
        lastLook = -1;
      }
      // The cup's row is read when something was said about it, and now and then.
      if (world.lines.length !== lastLook || world.clock.now() % MINUTE < 2_000) {
        lastLook = world.lines.length;
        // The answers are read before the row: if the row then says the cup is not over, neither was it when they were made.
        // An answer that fails because the test made a read fail is no answer; any other failure is the test's.
        const told = world.isDead
          ? []
          : await asked().catch((error: unknown) => {
              if (rate === 0) throw error;
              return [];
            });
        state = (await world.cup()).state;
        if (!over()) toldBeforeOver.push(...told);
      }
    });
    world.fault = () => false;
    world.moneyFault = () => false;
    if (world.isDead) {
      // The last write, the one that closed the cup, was followed by a death as well.
      deaths += 1;
      world.wakeFailures.length = 0;
      await world.restart();
    }
    world.before = () => Promise.resolve();
    // A table opened again from a checkpoint was rebuilt from exactly what the database held at the crash before it:
    // the points of every round finished before a crash are the points it went on with.
    world.opened.forEach((opened, index) => {
      if (opened.from === undefined) return;
      const restart = restarts.filter((at) => at.from <= index).at(-1);
      expect(restart, "a table was rebuilt from a checkpoint with no crash before it").toBeDefined();
      expect(JSON.stringify(opened.from)).toBe(restart!.saved.get(`${opened.input.table.stage}/${opened.input.table.tableNo}`));
      crashes.restoredExactly += 1;
    });
    const first = world.net.sent.find((sent) => sent.payload.startsWith(TABLE_FRAME));
    const firstAt = first === undefined ? undefined : (JSON.parse(first.payload) as TableMessage).serverNow;
    return { present, absent, actors, watchers, firstFrameLateMs: firstAt === undefined ? undefined : firstAt - START, toldBeforeOver, deaths, crashes, realMs: Math.round(performance.now() - began) };
  }

  /**
   * What must hold of the money and the seed of any cup that is over, from the
   * ledger and from what everyone is told. `prizes` are the finalists' by
   * account; none for a refunded cup.
   */
  async function expectSettled(sim: Simulated, state: "paid" | "refunded", prizes: ReadonlyMap<string, number>): Promise<cup.SettledCup> {
    const everyone = [...sim.present, ...sim.absent];
    const seed = Buffer.from(await world.seed()).toString("hex");
    const ledger = await world.ledger();
    const sumOf = (...reasons: string[]): number => ledger.filter((row) => reasons.includes(row.reason)).reduce((total, row) => total + row.delta, 0);
    const pool = state === "paid" ? cup.CUP_CONFIG.guarantee + FEE * everyone.length : 0;
    // "Nauda": the prizes are the pool; the fees are one for every entry of a paid cup, and none of a refunded one.
    expect(sumOf("cup_prize")).toBe(pool);
    expect(sumOf("cup_entry", "cup_refund")).toBe(state === "paid" ? -FEE * everyone.length : 0);
    expect(ledger.filter((row) => row.reason === "cup_entry").map((row) => row.user_id)).toEqual([...everyone].sort());
    expect(ledger.filter((row) => row.reason === "cup_prize").map((row) => [row.user_id, row.delta])).toEqual([...prizes].sort(([a], [b]) => a.localeCompare(b, "en")));
    expect(ledger.filter((row) => row.reason === "cup_refund").map((row) => row.user_id)).toEqual(state === "paid" ? [] : [...everyone].sort());
    // Every account began with exactly one fee: it has its prize now, or nothing, or its fee again.
    expect(await world.balances(everyone)).toEqual(everyone.map((userId) => (state === "paid" ? (prizes.get(userId) ?? 0) : FEE)));
    expect(await world.prizes()).toEqual(Object.fromEntries(prizes));
    expect(await world.feesHeld()).toBe(state === "paid" ? FEE * everyone.length : 0);

    // Next week's cup is everyone's current cup and takes a registration; this one is told beside it, with its seed.
    const view = await world.service.current();
    expect(view.cup).toMatchObject({ id: "cup-2026-W52", state: "registration", entries: 0, seedCommitment: null });
    const last = view.last!;
    expect(last).toMatchObject({ id: CUP_ID, state, startsAt: START, fieldSize: sim.present.length, seed, seedCommitment: createHash("sha256").update(Buffer.from(seed, "hex")).digest("hex") });
    const [newcomer] = await world.addAccounts(1, "next");
    expect(await world.service.register(newcomer!, "cup-2026-W52")).toMatchObject({ ok: true, view: { cup: { entries: 1 }, me: { entry: { state: "registered" } } } });
    // Until the cup was over, no answer held its seed; the commitment was in every one from check-in on.
    expect(sim.toldBeforeOver.length).toBeGreaterThan(1);
    for (const told of sim.toldBeforeOver) {
      expect(told.includes(seed), "an answer held the seed of a cup that was not over").toBe(false);
      expect(told).toContain(last.seedCommitment);
    }
    expect(world.lines.join("\n")).not.toContain(seed);
    return last;
  }

  /**
   * No deal attempt of a table was opened twice, a table's attempts only rose,
   * the database holds the last of them, and every round any frame shows in
   * play was dealt by an attempt opened for its table. Returns how many
   * (table, round, attempt) deals the frames showed.
   */
  async function expectEveryAttemptOnce(): Promise<number> {
    const opened = world.opened.map(({ input }) => `${input.table.stage}/${input.table.tableNo}/${input.dealAttempt}`);
    expect(new Set(opened).size, "a deal attempt was opened twice").toBe(opened.length);
    const last = new Map<string, number>();
    for (const { input } of world.opened) {
      const table = `${input.table.stage}/${input.table.tableNo}`;
      expect(input.dealAttempt).toBeGreaterThan(last.get(table) ?? 0);
      last.set(table, input.dealAttempt);
    }
    for (const row of await world.tables()) {
      // A claim may have raised it once more without a table being opened by it, when the opening failed.
      expect(row.deal_attempt).toBeGreaterThanOrEqual(last.get(`${row.stage_idx}/${row.table_no}`) ?? 0);
    }
    const openedSet = new Set(opened);
    const dealt = new Set<string>();
    for (const sent of world.net.sent) {
      if (!sent.payload.startsWith(TABLE_FRAME)) continue;
      const { view } = JSON.parse(sent.payload) as TableMessage;
      if (view.game.turnId === undefined) continue;
      // A turn id is "<deal attempt>.<n>".
      const attempt = view.game.turnId.split(".")[0];
      expect(openedSet.has(`${view.stage}/${view.tableNo}/${attempt}`), "a round was dealt by an attempt nobody opened").toBe(true);
      dealt.add(`${view.stage}/${view.tableNo}/${view.game.currentRound}/${attempt}`);
    }
    return dealt.size;
  }

  /** Everything that must hold of a cup that was played to its end, from what the database holds. */
  async function expectAWholeCup(sim: Simulated): Promise<Record<string, number>> {
    const { present, absent } = sim;
    const n = present.length;
    const seed = await world.seed();
    expect(await world.cup()).toMatchObject({ state: "paid", stage_idx: null, field_size: n, cancel_reason: null });

    // Every stage has the numbers the plan gave it, and is complete.
    const planned = cup.plan(n).map(cup.stageRow);
    const stages = await world.stages();
    expect(stages.map(({ idx, rule, players, tables, lucky, rounds }) => ({ index: idx, rule, players, tables, lucky, rounds }))).toEqual(planned);
    expect(stages.every((stage) => stage.state === "complete" && stage.started_at !== null && stage.completed_at !== null)).toBe(true);

    const allSeats = await world.seats();
    const allTables = await world.tables();
    let field = present;
    const lastStageOf = new Map<string, number>();
    for (const stage of planned) {
      const seats = allSeats.filter((row) => row.stage_idx === stage.index);
      const people = seats.filter((row) => row.user_id !== null).map((row) => row.user_id!);
      // The planned numbers, and nobody at two tables.
      expect(people).toHaveLength(stage.players);
      expect(new Set(people).size).toBe(stage.players);
      expect(seats).toHaveLength(stage.tables * 4);
      expect(seats.filter((row) => row.user_id === null).length).toBe(stage.tables * 4 - stage.players);
      if (stage.index > 0) expect(seats.filter((row) => row.user_id === null)).toEqual([]);
      // The draw can be made again from the seed and who came through.
      expect(await world.drawn(stage.index)).toEqual(cup.draw(seed, stage, keyedPlayers(field)));
      // Every table played all its rounds and is complete.
      const tables = allTables.filter((row) => row.stage_idx === stage.index);
      expect(tables.map((row) => [row.state, row.round_no])).toEqual(Array.from({ length: stage.tables }, () => ["complete", stage.rounds]));
      for (const userId of people) lastStageOf.set(userId, stage.index);

      // Who went on follows from the points that were written, by the rules alone.
      const results: cup.TableResult[] = tables.map((table) => ({
        tableNo: table.table_no,
        seats: seats.filter((row) => row.table_no === table.table_no).map((row) => resultOf(seed, row))
      }));
      for (const result of results) {
        const places = new Map(cup.rankTable(result.seats).flatMap((seat) => (seat.kind === "user" ? [[seat.userId, seat.place] as const] : [])));
        for (const row of seats.filter((at) => at.table_no === result.tableNo)) {
          expect(row.place).toBe(row.user_id === null ? null : places.get(row.user_id));
        }
      }
      const advanced = seats.filter((row) => row.advanced === 1).map((row) => row.user_id!);
      if (stage.rule === "final") {
        expect(seats.every((row) => row.advanced === null)).toBe(true);
        break;
      }
      const outcome = cup.advancers(stage as cup.AdvanceRule, results);
      expect([...advanced].sort()).toEqual(outcome.advancers.map((standing) => standing.userId).sort());
      expect(seats.filter((row) => row.advanced === 0).map((row) => row.user_id).sort()).toEqual(outcome.eliminated.map((standing) => standing.userId).sort());
      expect(advanced).toHaveLength(planned[stage.index + 1]!.players);
      field = advanced.sort();
    }

    // Every entry: out in the last stage it sat in, a finalist with a place, or someone who did not check in.
    const entries = await world.entries();
    const finalists = entries.filter((row) => row.state === "finalist");
    const finalIndex = planned.length - 1;
    expect(finalists.map((row) => row.final_place).sort()).toEqual([1, 2, 3, 4]);
    expect(finalists.map((row) => row.user_id).sort()).toEqual(field);
    const finalPlaces = new Map(allSeats.filter((row) => row.stage_idx === finalIndex).map((row) => [row.user_id, row.place]));
    for (const row of entries) {
      if (absent.includes(row.user_id)) {
        expect(row).toEqual({ user_id: row.user_id, state: "no_show", display_name: null, out_stage: null, final_place: null });
        continue;
      }
      expect(row.display_name).toBe(nameOf(row.user_id));
      if (row.state === "finalist") {
        expect(row.final_place).toBe(finalPlaces.get(row.user_id));
        expect(lastStageOf.get(row.user_id)).toBe(finalIndex);
      } else {
        expect(row).toMatchObject({ state: "eliminated", out_stage: lastStageOf.get(row.user_id), final_place: null });
        expect(row.out_stage).toBeLessThan(finalIndex);
      }
    }
    expect(entries).toHaveLength(n + absent.length);

    // The money. The pool is the guarantee and the fee of every entry, no-shows' included; the final's places share it 50, 25, 15, 10.
    const pool = cup.CUP_CONFIG.guarantee + FEE * (n + absent.length);
    const amounts = [pool / 2, pool / 4, (pool * 15) / 100, pool / 10];
    expect(amounts.every(Number.isInteger)).toBe(true);
    expect(amounts).toEqual(cup.prizes(n + absent.length));
    const prizes = new Map(finalists.map((row) => [row.user_id, amounts[row.final_place! - 1]!]));
    const last = await expectSettled(sim, "paid", prizes);
    expect(last).toMatchObject({
      prizePool: pool,
      places: [...finalists].sort((a, b) => a.final_place! - b.final_place!).map((row) => ({ place: row.final_place, name: nameOf(row.user_id), prize: prizes.get(row.user_id) }))
    });
    // What the cup meant to an account, as it is told now.
    for (const row of [entries[0]!, ...finalists, entries.find((entry) => entry.state === "eliminated")!, entries.find((entry) => entry.state === "no_show")!]) {
      const view = await world.service.current(row.user_id);
      expect(view.last).toEqual(last);
      expect(view.me?.standing).toBeUndefined();
      expect(view.me?.last).toEqual(
        row.state === "finalist"
          ? { kind: "finalist", place: row.final_place, prize: prizes.get(row.user_id) }
          : row.state === "eliminated"
            ? { kind: "eliminated", stage: row.out_stage }
            : { kind: "no_show" }
      );
    }

    // What a connection last saw of a finished table is what was written of it.
    let compared = 0;
    for (const client of [...sim.actors.flatMap((actor) => actor.conns), ...sim.watchers]) {
      for (const view of [client.table()?.view, client.watched()?.view]) {
        if (view === undefined || view.moment.kind !== "over") continue;
        const written = allSeats.filter((row) => row.stage_idx === view.stage && row.table_no === view.tableNo);
        expect(view.seats.map((seat) => seat.points)).toEqual(written.map((row) => row.points));
        expect(view.seats.map((seat) => (seat.kind === "user" && seat.control === "autopilot" ? 1 : null))).toEqual(written.map((row) => row.away));
        compared += 1;
      }
    }

    // No frame to anyone held a tile another seat still held, the seed, a deal's seed or a tie key;
    // and every tile anyone was seen to hold or play is the one the seed deals to that seat.
    const looked = lookAtEverything(world.net);
    expect(world.net.logged).toEqual([]);
    const deals = await expectEveryAttemptOnce();
    return {
      deals,
      crashes: sim.crashes.at.length,
      tablesRestoredFromACheckpoint: sim.crashes.restoredExactly,
      stages: planned.length,
      tables: allTables.length,
      framesChecked: looked.frames,
      framesWithHiddenTiles: looked.withHiddenTiles,
      framesToWatchers: looked.toWatchers,
      connections: looked.connections,
      finishedTablesCompared: compared,
      writesMadeToFail: world.faults,
      wakesThatFailed: world.wakeFailures.length,
      serversThatDied: sim.deaths,
      prizePool: pool,
      firstFrameLateMs: sim.firstFrameLateMs ?? -1,
      fakeMinutes: Math.round((world.clock.now() - START) / MINUTE),
      realMs: sim.realMs
    };
  }

  it.each<[number, number, SimOptions]>([...FIELDS[part]])(
    "a field of %i, and %i who did not check in, is played to the end of its final and paid",
    async (n, noShows, options) => {
      const sim = await simulate(n, noShows, options);

      const numbers = await expectAWholeCup(sim);

      // Every kind of player was there, and those who left came back.
      const kinds = new Set(sim.actors.map((actor) => actor.behaviour));
      expect([...kinds].sort()).toEqual([...(n > options.connected ? ["ghost"] : []), "drops", "plays", "second_device", "stalls"].sort());
      expect(sim.actors.filter((actor) => actor.behaviour === "drops").some((actor) => actor.leftAndCameBack)).toBe(true);
      expect(sim.actors.filter((actor) => actor.behaviour === "second_device").some((actor) => actor.conns.length === 2)).toBe(true);
      expect(numbers.framesWithHiddenTiles).toBeGreaterThan(1_000);
      expect(numbers.framesToWatchers).toBeGreaterThan(100);
      expect(numbers.finishedTablesCompared).toBeGreaterThan(4);
      // The first table message went out at the start instant itself.
      expect(numbers.firstFrameLateMs).toBe(0);
      if (options.faultRate === undefined) {
        expect(world.wakeFailures).toEqual([]);
      } else {
        expect(numbers.writesMadeToFail).toBeGreaterThan(0);
      }
      const refusals = world.lines.filter((line) => line.includes("prizes not paid"));
      expect(refusals).toEqual(
        options.prizeRefusals === undefined ? [] : Array.from({ length: options.prizeRefusals }, () => `[cup] ${CUP_ID}: 4 of 4 prizes not paid (Error 57P01); the next turn tries again`)
      );
      // Four prizes and the cup's last step: a server died after each of them.
      expect(numbers.serversThatDied).toBe(options.diesAfterEverySettlementWrite === true ? 5 : 0);
      expect(world.lines.filter((line) => line.includes("STOPPED"))).toEqual([]);
      // Every kind of crash that was asked for happened at least once, and each was followed by a process that went on.
      expect(new Set(sim.crashes.at)).toEqual(new Set(options.crashes ?? []));
      // Tables are rebuilt from a checkpoint after a crash, and never without one.
      expect((numbers.tablesRestoredFromACheckpoint ?? 0) > 0).toBe(options.crashes !== undefined);
      console.info(`[cup simulation] field ${n}: ${JSON.stringify({ ...numbers, crashedAt: sim.crashes.at.join(",") })}`);
    },
    600_000
  );

  if (part === "crashes") it("a field of 17 whose server crashes mid-round and stays down longer than a running cup survives: cancelled as server_down, every fee back, the no-shows' too", async () => {
    const sim = await simulate(17, 3, { connected: 17, watchEvery: 2, crashes: ["checkpoint", "mid_round"], downMs: [5_000, cup.CUP_CONFIG.recoveryLimitMs + MINUTE] });

    // The first crash is short, the second too long.
    expect(sim.crashes.at).toEqual(["checkpoint", "mid_round"]);
    expect(await world.cup()).toMatchObject({ state: "refunded", cancel_reason: "server_down", stage_idx: null });
    const last = await expectSettled(sim, "refunded", new Map());
    expect(last).toMatchObject({ state: "refunded", cancelReason: "server_down" });
    for (const userId of [sim.present[0]!, sim.absent[0]!]) {
      expect((await world.service.current(userId)).me).toMatchObject({ entry: null, balance: FEE, last: { kind: "refunded", amount: FEE } });
    }
    expect(await expectEveryAttemptOnce()).toBeGreaterThan(0);
    expect(world.lines).toContainEqual(expect.stringContaining(`[cup] ${CUP_ID}: cancelled, server_down`));
    expect(world.wakeFailures).toEqual([]);
  }, 600_000);

  if (part === "payouts") it.each<[string, SimOptions, number]>([
    ["", { connected: 8, watchEvery: 1 }, 0],
    // Eleven fees and the cup's last step: a server died after each of them.
    [", by servers that die right after every write of the refund", { connected: 8, watchEvery: 1, diesAfterEverySettlementWrite: true }, 12]
  ])("a field of 8 is cancelled at its start and refunded%s: nobody is sent a table, and every balance is what it was", async (_how, options, deaths) => {
    const sim = await simulate(8, 3, options);

    expect(sim.deaths).toBe(deaths);
    expect(await world.cup()).toMatchObject({ state: "refunded", cancel_reason: "below_min_field", stage_idx: null, field_size: null });
    expect(await world.stages()).toEqual([]);
    expect(await world.tables()).toEqual([]);
    expect(world.opened).toEqual([]);
    expect(world.net.sent.filter((sent) => sent.payload.includes('"CUP_'))).toEqual([]);
    const entries = await world.entries();
    expect(entries.filter((row) => row.state === "checked_in").map((row) => row.user_id)).toEqual(sim.present);
    expect(entries.filter((row) => row.state === "no_show").map((row) => row.user_id)).toEqual(sim.absent);
    const last = await expectSettled(sim, "refunded", new Map());
    expect(last).toMatchObject({ state: "refunded", cancelReason: "below_min_field" });
    for (const userId of [sim.present[0]!, sim.absent[0]!]) {
      expect((await world.service.current(userId)).me).toMatchObject({ entry: null, balance: FEE, last: { kind: "refunded", amount: FEE } });
    }
    expect(world.wakeFailures).toEqual([]);
  }, 60_000);
});

/** A seat row as the ranking reads it: its score, and for a person the tie key the seed gives it at that table. */
function resultOf(seed: cup.MasterSeed, row: SeatDbRow): cup.SeatResult {
  const score = { seat: row.seat as cup.SeatNo, points: row.points, exactBids: row.exact_bids, lastRoundPoints: row.last_round_points };
  return row.user_id === null
    ? { kind: "filler", ...score }
    : { kind: "user", userId: row.user_id, ...score, tieKey: cup.tieKey(seed, row.stage_idx, row.table_no, publicKeyOf(row.user_id)) };
}
