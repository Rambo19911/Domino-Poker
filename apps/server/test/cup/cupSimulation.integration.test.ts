import { createHash } from "node:crypto";

import { cup } from "@domino-poker/shared";
import { afterEach, expect, it } from "vitest";

import { keyOf, type Client, type TableMessage } from "./netWorld.js";
import { describeIfPostgres } from "./pgSchema.js";
import { CUP_ID, FEE, nameOf, PlayWorld, START, type SeatDbRow } from "./playWorld.js";
import { lookAtEverything } from "./secrecy.js";

/**
 * Whole cups, from registration to the end of the final, as the server runs
 * them: the real service, conductor, wake loop and store on PostgreSQL, the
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
  readonly realMs: number;
}

interface SimOptions {
  /** How many of the field connect at all; the rest never show up at their tables. */
  readonly connected: number;
  /** One table in this many is watched by an account outside the cup; the final always is. */
  readonly watchEvery: number;
  /** How often a write of the cup fails, per call. */
  readonly faultRate?: number;
}

describeIfPostgres("Weekly Cup: whole cups, simulated (real PostgreSQL, real tables behind the real gateway, fake clock)", () => {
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
    world.fault = (method) => rate > 0 && chance(n, "fault", method, (calls += 1)) < rate;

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
    const over = (): boolean => state === "finished" || state === "cancelled";
    let lastLook = 0;
    await world.run(over, async () => {
      await everyoneActs();
      // The cup's row is read when something was said about it, and now and then.
      if (world.lines.length !== lastLook || world.clock.now() % MINUTE < 2_000) {
        lastLook = world.lines.length;
        state = (await world.cup()).state;
      }
    });
    world.fault = () => false;
    const first = world.net.sent.find((sent) => sent.payload.startsWith(TABLE_FRAME));
    const firstAt = first === undefined ? undefined : (JSON.parse(first.payload) as TableMessage).serverNow;
    return { present, absent, actors, watchers, firstFrameLateMs: firstAt === undefined ? undefined : firstAt - START, realMs: Math.round(performance.now() - began) };
  }

  /** Everything that must hold of a cup that was played to its end, from what the database holds. */
  async function expectAWholeCup(sim: Simulated): Promise<Record<string, number>> {
    const { present, absent } = sim;
    const n = present.length;
    const seed = await world.seed();
    expect(await world.cup()).toMatchObject({ state: "finished", stage_idx: null, field_size: n, cancel_reason: null });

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
      expect(await world.drawn(stage.index)).toEqual(cup.draw(seed, stage, field));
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

    // What an account is told, and the money: every fee is still held (prizes and refunds are the next slice's).
    for (const row of [entries[0]!, finalists[0]!, entries.find((entry) => entry.state === "eliminated")!, entries.find((entry) => entry.state === "no_show")!]) {
      const view = await world.service.current(row.user_id);
      expect(view.cup).toMatchObject({ id: CUP_ID, state: "finished" });
      expect(view.me?.standing).toEqual(
        row.state === "finalist" ? { kind: "finalist", place: row.final_place } : row.state === "eliminated" ? { kind: "eliminated", stage: row.out_stage } : undefined
      );
    }
    expect(await world.feesHeld()).toBe((n + absent.length) * FEE);

    // What a connection last saw of a finished table is what was written of it.
    let compared = 0;
    for (const client of [...sim.actors.flatMap((actor) => actor.conns), ...sim.watchers]) {
      for (const view of [client.table()?.view, client.watched()?.view]) {
        if (view === undefined || view.moment.kind !== "over") continue;
        const written = allSeats.filter((row) => row.stage_idx === view.stage && row.table_no === view.tableNo);
        expect(view.seats.map((seat) => seat.points)).toEqual(written.map((row) => row.points));
        compared += 1;
      }
    }

    // No frame to anyone held a tile another seat still held, the seed, a deal's seed or a tie key;
    // and every tile anyone was seen to hold or play is the one the seed deals to that seat.
    const looked = lookAtEverything(world.net);
    expect(world.net.logged).toEqual([]);
    return {
      stages: planned.length,
      tables: allTables.length,
      framesChecked: looked.frames,
      framesWithHiddenTiles: looked.withHiddenTiles,
      framesToWatchers: looked.toWatchers,
      connections: looked.connections,
      finishedTablesCompared: compared,
      writesMadeToFail: world.faults,
      wakesThatFailed: world.wakeFailures.length,
      firstFrameLateMs: sim.firstFrameLateMs ?? -1,
      fakeMinutes: Math.round((world.clock.now() - START) / MINUTE),
      realMs: sim.realMs
    };
  }

  it.each<[number, number, SimOptions]>([
    [9, 2, { connected: 9, watchEvery: 1 }],
    [16, 1, { connected: 16, watchEvery: 1, faultRate: 0.03 }],
    [17, 3, { connected: 17, watchEvery: 1 }],
    [40, 2, { connected: 16, watchEvery: 3, faultRate: 0.02 }],
    [65, 4, { connected: 16, watchEvery: 4 }]
  ])(
    "a field of %i, and %i who did not check in, is played to the end of its final",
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
      console.info(`[cup simulation] field ${n}: ${JSON.stringify(numbers)}`);
    },
    600_000
  );

  it("a field of 8 is cancelled at its start: nobody is sent a table, and every fee is still held", async () => {
    const sim = await simulate(8, 3, { connected: 8, watchEvery: 1 });

    expect(await world.cup()).toMatchObject({ state: "cancelled", cancel_reason: "below_min_field", stage_idx: null, field_size: null });
    expect(await world.stages()).toEqual([]);
    expect(await world.tables()).toEqual([]);
    expect(world.opened).toEqual([]);
    expect(world.net.sent.filter((sent) => sent.payload.includes('"CUP_'))).toEqual([]);
    const entries = await world.entries();
    expect(entries.filter((row) => row.state === "checked_in").map((row) => row.user_id)).toEqual(sim.present);
    expect(entries.filter((row) => row.state === "no_show").map((row) => row.user_id)).toEqual(sim.absent);
    expect(await world.feesHeld()).toBe(11 * FEE);
    expect((await world.service.current(sim.present[0])).cup.state).toBe("cancelled");
    expect(world.wakeFailures).toEqual([]);
  }, 60_000);
});

/** A seat row as the ranking reads it: its score, and for a person the tie key the seed gives it at that table. */
function resultOf(seed: cup.MasterSeed, row: SeatDbRow): cup.SeatResult {
  const score = { seat: row.seat as cup.SeatNo, points: row.points, exactBids: row.exact_bids, lastRoundPoints: row.last_round_points };
  return row.user_id === null
    ? { kind: "filler", ...score }
    : { kind: "user", userId: row.user_id, ...score, tieKey: cup.tieKey(seed, row.stage_idx, row.table_no, row.user_id) };
}
