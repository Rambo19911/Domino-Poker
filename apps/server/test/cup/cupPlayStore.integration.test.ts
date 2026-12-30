import { cup, publicAvatarKey } from "@domino-poker/shared";
import { Client } from "pg";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CupInvariantError, type CupPlayStore, type PlayedSeat, type StageEndFacts, type StartFacts } from "../../src/cup/CupPlayStore.js";
import { keyedPlayers, publicKeyOf, publicKeysOf } from "./keys.js";
import { describeIfPostgres } from "./pgSchema.js";
import { CUP_ID, GAP, OPENS, PlayWorld, START } from "./playWorld.js";

// Plays many fake-clock steps against a real database: vitest's 5 s default times it out on a loaded machine.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

/**
 * The store of a cup that is played, against real PostgreSQL: what each
 * transition leaves in the rows, run once, twice, and by two at the same time.
 * The decisions are the real ones (`cup.decideStart`, `cup.decideStageEnd`).
 */

const SEED = Uint8Array.from({ length: 32 }, (_unused, index) => (index * 17 + 9) & 0xff);
const NOW = START + 300;

const startWith = (now = NOW) => (facts: StartFacts) => cup.decideStart({ ...facts, now });
const endWith = (now: number) => (facts: StageEndFacts) => cup.decideStageEnd({ ...facts, now });
const key = (stage: number, tableNo: number): cup.TableKey => ({ cupId: CUP_ID, stage, tableNo });

describeIfPostgres("Weekly Cup: the rows of a cup that is played (real PostgreSQL)", () => {
  let world: PlayWorld;
  let play: CupPlayStore;

  beforeEach(async () => {
    world = await PlayWorld.open({ seed: SEED });
    play = world.store.play;
  });

  afterEach(async () => {
    expect(world.wakeFailures).toEqual([]);
    await world.close();
  });

  /** Starts a cup of `n` checked-in entries and returns what was decided. */
  async function started(n: number, registered = 0): Promise<Extract<cup.StartDecision, { kind: "run" }>> {
    await world.seedEntries(n, registered);
    const decision = await play.start({ cupId: CUP_ID, rev: 1, decide: startWith() });
    if (decision?.kind !== "run") throw new Error("The cup did not start.");
    return decision;
  }

  const finishTables = (stage: number, at: number): Promise<void> => world.finishTables(stage, at);

  it("the cup the conductor is told of: none in registration, the one in check-in, then the running one with its stage's progress", async () => {
    expect(await play.cupsInPlay()).toEqual([]);
    await world.seedEntries(9);
    expect(await play.cupsInPlay()).toMatchObject([{ cup: { id: CUP_ID, state: "check_in", rev: 1, startsAt: START }, stage: undefined }]);

    await play.start({ cupId: CUP_ID, rev: 1, decide: startWith() });
    expect(await play.cupsInPlay()).toMatchObject([{ cup: { id: CUP_ID, state: "running", rev: 2 }, stage: { index: 0, tables: 3, complete: 0 } }]);

    await play.saveResult(key(0, 2), 0, { rounds: 7, seats: [], at: NOW });
    expect((await play.cupsInPlay())[0]?.stage).toEqual({ index: 0, tables: 3, complete: 1 });
    expect(JSON.stringify(await play.cupsInPlay())).not.toContain(Buffer.from(SEED).toString("hex"));
  });

  it("the start of a field of 8: the cup is cancelled with its reason, who did not check in is a no-show, and nothing is drawn", async () => {
    const { present, absent } = await world.seedEntries(8, 2);

    const decision = await play.start({ cupId: CUP_ID, rev: 1, decide: startWith() });

    expect(decision).toEqual({ kind: "cancel", noShows: absent, reason: "below_min_field" });
    expect(await world.cup()).toMatchObject({ state: "cancelled", rev: 2, stage_idx: null, field_size: null, cancel_reason: "below_min_field" });
    expect((await world.entries()).map((row) => [row.user_id, row.state])).toEqual([...present.map((id) => [id, "checked_in"]), ...absent.map((id) => [id, "no_show"])]);
    expect(await world.stages()).toEqual([]);
    expect(await world.tables()).toEqual([]);
    // The conductor is still told of it: its fees are to be returned.
    expect(await play.cupsInPlay()).toMatchObject([{ cup: { id: CUP_ID, state: "cancelled", rev: 2 }, stage: undefined }]);
    expect(await play.stageToOpen(CUP_ID)).toBeUndefined();
  });

  it("the start of a field of 9: stages by the plan, the draw of the heats from the seed, names frozen, play one gap away", async () => {
    await world.seedEntries(9, 2);
    await world.rows(`INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at)
                      SELECT id, id, id, 'x', 'avatar-01', 1, 1 FROM UNNEST(ARRAY['w1', 'q1']) AS id`);
    await world.rows(`INSERT INTO cup_entries (cup_id, user_id, attempt, state) VALUES ($1, 'w1', 1, 'withdrawn'), ($1, 'q1', 1, 'pending')`, [CUP_ID]);

    const decision = await play.start({ cupId: CUP_ID, rev: 1, decide: startWith() });

    const field = Array.from({ length: 9 }, (_unused, index) => `c00${index + 1}`);
    expect(decision?.kind).toBe("run");
    expect(await world.cup()).toMatchObject({ state: "running", rev: 2, stage_idx: 0, field_size: 9, cancel_reason: null });
    expect(await world.stages()).toEqual([
      { idx: 0, rule: "heats", players: 9, tables: 3, lucky: 1, rounds: 7, state: "running", started_at: NOW + GAP, completed_at: null },
      { idx: 1, rule: "final", players: 4, tables: 1, lucky: 0, rounds: 40, state: "pending", started_at: null, completed_at: null }
    ]);
    expect(await world.tables()).toEqual([1, 2, 3].map((tableNo) => ({ stage_idx: 0, table_no: tableNo, state: "seated", round_no: 0, deal_attempt: 0, completed_at: null })));
    // The draw can be made again from the seed alone.
    expect(await world.drawn(0)).toEqual(cup.draw(SEED, { index: 0, tables: 3 }, keyedPlayers(field)));
    expect((await world.seats()).every((row) => row.points === 0 && row.place === null && row.advanced === null)).toBe(true);
    expect(await world.entries()).toEqual([
      ...field.map((id) => ({ user_id: id, state: "playing", display_name: `Name of ${id}`, out_stage: null, final_place: null })),
      { user_id: "q1", state: "pending", display_name: null, out_stage: null, final_place: null },
      { user_id: "r001", state: "no_show", display_name: null, out_stage: null, final_place: null },
      { user_id: "r002", state: "no_show", display_name: null, out_stage: null, final_place: null },
      { user_id: "w1", state: "withdrawn", display_name: null, out_stage: null, final_place: null }
    ]);
  });

  it("a name changed after the start is not the name the cup shows", async () => {
    await started(9);
    await world.rows(`UPDATE users SET username = 'Renamed' WHERE id = 'c001'`);

    const stage = await play.stageToOpen(CUP_ID);

    expect(stage?.tables.flatMap((table) => Object.entries(table.displayNames)).find(([userId]) => userId === "c001")).toEqual(["c001", "Name of c001"]);
  });

  it("a seat is opened with the account's picture as it is now: a preset, or an uploaded one with its version", async () => {
    await started(9);
    await world.rows(`UPDATE users SET avatar = 'custom', updated_at = 4242 WHERE id = 'c001'`);
    await world.rows(`UPDATE users SET avatar = 'avatar-07' WHERE id = 'c002'`);

    const stage = await play.stageToOpen(CUP_ID);
    const avatars = Object.fromEntries(stage?.tables.flatMap((table) => Object.entries(table.avatars)) ?? []);

    expect(avatars.c001).toBe(publicAvatarKey(publicKeyOf("c001"), "custom", 4242));
    expect(avatars.c002).toBe("avatar-07");
    expect(Object.keys(avatars).sort()).toEqual(Object.keys(Object.fromEntries(stage?.tables.flatMap((table) => Object.entries(table.displayNames)) ?? [])).sort());
  });

  it("the start run twice writes once: the second finds the cup started and is told nothing", async () => {
    await world.seedEntries(13, 1);
    const first = await play.start({ cupId: CUP_ID, rev: 1, decide: startWith() });
    const before = { cup: await world.cup(), stages: await world.stages(), seats: await world.seats(), entries: await world.entries() };

    // Later, with the revision it read before the first one, and with the new one.
    expect(await play.start({ cupId: CUP_ID, rev: 1, decide: startWith(NOW + 5_000) })).toBeUndefined();
    expect(await play.start({ cupId: CUP_ID, rev: 2, decide: startWith(NOW + 5_000) })).toBeUndefined();

    expect(first?.kind).toBe("run");
    expect({ cup: await world.cup(), stages: await world.stages(), seats: await world.seats(), entries: await world.entries() }).toEqual(before);
  });

  it("two processes that start the same cup at once: one writes, the other is told nothing, and the rows are one start's", async () => {
    await world.seedEntries(17, 3);
    const other = world.anotherStore().play;

    const outcomes = await Promise.all([
      play.start({ cupId: CUP_ID, rev: 1, decide: startWith(NOW) }),
      other.start({ cupId: CUP_ID, rev: 1, decide: startWith(NOW + 40) }),
      play.start({ cupId: CUP_ID, rev: 1, decide: startWith(NOW + 80) })
    ]);

    const written = outcomes.filter((outcome) => outcome !== undefined);
    expect(written).toHaveLength(1);
    expect(await world.cup()).toMatchObject({ state: "running", rev: 2, stage_idx: 0, field_size: 17 });
    expect(await world.tables()).toHaveLength(5);
    expect((await world.seats()).filter((row) => row.user_id !== null)).toHaveLength(17);
    expect((await world.stages())[0]?.started_at).toBe((written[0] as Extract<cup.StartDecision, { kind: "run" }>).draw.startsAt);
  });

  it("the start waits for a check-in that is being written, and counts it", async () => {
    const { present, absent } = await world.seedEntries(8, 1);
    // A check-in in flight: it holds the cup row as every write of an entry does, and has not committed.
    const checkIn = new Client({ connectionString: world.schema.url });
    await checkIn.connect();
    try {
      await checkIn.query("BEGIN");
      await checkIn.query(`SELECT 1 FROM cups WHERE id = $1 AND state = 'check_in' FOR SHARE`, [CUP_ID]);
      await checkIn.query(`UPDATE cup_entries SET state = 'checked_in' WHERE cup_id = $1 AND user_id = $2`, [CUP_ID, absent[0]]);

      let decided: cup.StartDecision | undefined;
      const starting = play.start({ cupId: CUP_ID, rev: 1, decide: startWith() }).then((decision) => {
        decided = decision;
      });
      await new Promise((resolve) => setTimeout(resolve, 150));
      expect(decided).toBeUndefined();
      expect((await world.cup()).state).toBe("check_in");

      await checkIn.query("COMMIT");
      await starting;
      // Nine checked in after all: the cup runs, with the late one drawn.
      expect(decided?.kind).toBe("run");
      expect((await world.seats()).map((row) => row.user_id).filter((id) => id !== null).sort()).toEqual([...present, absent[0]].sort());
    } finally {
      await checkIn.end();
    }
  });

  it("a decision that leaves a player out is not written at all: the start is rolled back and the cup stays in check-in", async () => {
    await world.seedEntries(12);
    const losesOne = (facts: StartFacts): cup.StartDecision => {
      const decision = cup.decideStart({ ...facts, now: NOW });
      if (decision.kind !== "run") return decision;
      const tables = decision.draw.tables.map((table) => (table.tableNo === 1 ? { ...table, seats: [table.seats[0], table.seats[1], table.seats[2], { kind: "filler", seat: 3 }] as cup.Table["seats"] } : table));
      return { ...decision, draw: { ...decision.draw, tables } };
    };

    const failed = await play.start({ cupId: CUP_ID, rev: 1, decide: losesOne }).catch((error: unknown) => error);

    expect(failed).toBeInstanceOf(CupInvariantError);
    expect((failed as CupInvariantError).problem).toBe("11 people seated, the stage has 12");
    expect(String((failed as Error).message)).not.toContain(Buffer.from(SEED).toString("hex"));
    expect(await world.cup()).toMatchObject({ state: "check_in", rev: 1, stage_idx: null, field_size: null });
    expect(await world.stages()).toEqual([]);
    expect(await world.seats()).toEqual([]);
    expect((await world.entries()).every((row) => row.state === "checked_in" && row.display_name === null)).toBe(true);
    // The real decision still starts it afterwards.
    expect((await play.start({ cupId: CUP_ID, rev: 1, decide: startWith() }))?.kind).toBe("run");
  });

  it("a decision that names an entry that is not there is rolled back", async () => {
    await world.seedEntries(9, 1);
    const ghost = (facts: StartFacts): cup.StartDecision => {
      const decision = cup.decideStart({ ...facts, now: NOW });
      return { ...decision, noShows: [...decision.noShows, "nobody"] };
    };

    const failed = await play.start({ cupId: CUP_ID, rev: 1, decide: ghost }).catch((error: unknown) => error);

    expect((failed as CupInvariantError).problem).toBe("no-shows: 1 rows written, 2 decided");
    expect(await world.cup()).toMatchObject({ state: "check_in", rev: 1 });
    expect((await world.entries()).filter((row) => row.state === "no_show")).toEqual([]);
  });

  it.each<[string, (decision: Extract<cup.StartDecision, { kind: "run" }>) => cup.StartDecision, string]>([
    [
      "calls someone who checked in a no-show",
      (decision) => ({ ...decision, noShows: [...decision.noShows, decision.players[0]!.userId] }),
      "no-shows: 1 rows written, 2 decided"
    ],
    [
      "gives a seat to someone who did not check in",
      (decision) => ({ ...decision, players: [...decision.players, { userId: "r001", displayName: "x" }] }),
      "players: 9 rows written, 10 decided"
    ]
  ])("a decision that %s is rolled back", async (_what, spoil, problem) => {
    await world.seedEntries(9, 1);

    const failed = await play
      .start({ cupId: CUP_ID, rev: 1, decide: (facts) => spoil(cup.decideStart({ ...facts, now: NOW }) as Extract<cup.StartDecision, { kind: "run" }>) })
      .catch((error: unknown) => error);

    expect((failed as CupInvariantError).problem).toBe(problem);
    expect(await world.cup()).toMatchObject({ state: "check_in", rev: 1 });
    expect((await world.entries()).map((row) => row.state)).toEqual([...Array.from({ length: 9 }, () => "checked_in"), "registered"]);
  });

  it.each<[string, string, string]>([
    ["the stage that ends is not the one that runs", `UPDATE cup_stages SET state = 'pending', started_at = NULL WHERE idx = 0`, "the stage that ended: 0 rows written, 1 decided"],
    ["the next stage has already begun", `UPDATE cup_stages SET state = 'running', started_at = 1 WHERE idx = 1`, "the stage that starts: 0 rows written, 1 decided"],
    [
      "someone who plays holds no seat of the next stage",
      `UPDATE cup_entries SET state = CASE WHEN user_id = 'r001' THEN 'playing' ELSE 'no_show' END
        WHERE user_id IN ('r001', (SELECT user_id FROM cup_seats WHERE stage_idx = 0 AND table_no = 1 AND seat = 0))`,
      "3 of 4 playing entries hold a seat of the stage"
    ]
  ])("rows that do not fit when a stage ends (%s): nothing is written", async (_what, spoil, problem) => {
    // Thirteen in four heats: three seats are bots', and seat 0 of every table wins and goes on.
    await started(13, 1);
    await finishTables(0, NOW + 1);
    await world.rows(spoil);
    const before = { cup: await world.cup(), stages: await world.stages(), seats: await world.seats(), entries: await world.entries() };

    const failed = await play.endStage({ cupId: CUP_ID, rev: 2, stage: 0, at: NOW + 2, decide: endWith(NOW + 2) }).catch((error: unknown) => error);

    expect(failed).toBeInstanceOf(CupInvariantError);
    expect((failed as CupInvariantError).problem).toBe(problem);
    expect({ cup: await world.cup(), stages: await world.stages(), seats: await world.seats(), entries: await world.entries() }).toEqual(before);
  });

  it.each<[string, (decision: Extract<cup.StageEndDecision, { kind: "advance" }>) => cup.StageEndDecision, string]>([
    [
      "puts out someone who does not play",
      (decision) => ({ ...decision, eliminated: decision.eliminated.map((standing, index) => (index === 0 ? { ...standing, userId: "r001" } : standing)) }),
      "eliminated: 8 rows written, 9 decided"
    ],
    [
      "sends on someone who was not at the stage's tables",
      (decision) => ({ ...decision, advancers: decision.advancers.map((standing, index) => (index === 0 ? { ...standing, userId: "r001" } : standing)) }),
      "3 advanced, the stage has 4"
    ]
  ])("a stage's end whose decision %s is not written", async (_what, spoil, problem) => {
    await started(13, 1);
    await finishTables(0, NOW + 1);
    const before = { cup: await world.cup(), stages: await world.stages(), seats: await world.seats(), entries: await world.entries() };
    const spoiled = (facts: StageEndFacts): cup.StageEndDecision => spoil(endWith(NOW + 2)(facts) as Extract<cup.StageEndDecision, { kind: "advance" }>);

    const failed = await play.endStage({ cupId: CUP_ID, rev: 2, stage: 0, at: NOW + 2, decide: spoiled }).catch((error: unknown) => error);

    expect((failed as CupInvariantError).problem).toBe(problem);
    expect({ cup: await world.cup(), stages: await world.stages(), seats: await world.seats(), entries: await world.entries() }).toEqual(before);
  });

  it("a final that would leave someone still playing in a finished cup is not written", async () => {
    await started(9);
    await finishTables(0, NOW + 1);
    await play.endStage({ cupId: CUP_ID, rev: 2, stage: 0, at: NOW + 2, decide: endWith(NOW + 2) });
    await finishTables(1, NOW + 3);
    const out = (await world.entries()).find((row) => row.state === "eliminated")!.user_id;
    await world.rows(`UPDATE cup_entries SET state = 'playing', out_stage = NULL WHERE user_id = $1`, [out]);

    const failed = await play.endStage({ cupId: CUP_ID, rev: 3, stage: 1, at: NOW + 4, decide: endWith(NOW + 4) }).catch((error: unknown) => error);

    expect((failed as CupInvariantError).problem).toBe("1 entries still play in a finished cup");
    expect(await world.cup()).toMatchObject({ state: "running", rev: 3, stage_idx: 1 });
    expect((await world.entries()).filter((row) => row.state === "finalist")).toEqual([]);
  });

  it("a final whose decision gives a place to someone who is out is not written", async () => {
    await started(9);
    await finishTables(0, NOW + 1);
    await play.endStage({ cupId: CUP_ID, rev: 2, stage: 0, at: NOW + 2, decide: endWith(NOW + 2) });
    await finishTables(1, NOW + 3);
    const out = (await world.entries()).find((row) => row.state === "eliminated")!.user_id;
    const spoiled = (facts: StageEndFacts): cup.StageEndDecision => {
      const decision = cup.decideStageEnd({ ...facts, now: NOW + 4 });
      if (decision.kind !== "finish") throw new Error("not the final");
      return { ...decision, places: decision.places.map((entry) => (entry.place === 4 ? { userId: out, place: 4 } : entry)) };
    };

    const failed = await play.endStage({ cupId: CUP_ID, rev: 3, stage: 1, at: NOW + 4, decide: spoiled }).catch((error: unknown) => error);

    expect((failed as CupInvariantError).problem).toBe("finalists: 3 rows written, 4 decided");
    expect(await world.cup()).toMatchObject({ state: "running", rev: 3, stage_idx: 1 });
    expect((await world.entries()).filter((row) => row.state === "finalist")).toEqual([]);
  });

  it("the stage a running cup is in, as its tables are opened: the seed, the rounds, the start instant, seats and names as they were written", async () => {
    const decision = await started(9);

    const stage = await play.stageToOpen(CUP_ID);

    expect(stage).toEqual({
      cupId: CUP_ID,
      masterSeed: SEED,
      stage: { index: 0, rule: "heats", players: 9, tables: 3, lucky: 1, rounds: 7 },
      startsAt: NOW + GAP,
      tables: decision.draw.tables.map((table) => ({
        table,
        dealAttempt: 0,
        displayNames: Object.fromEntries(table.seats.flatMap((seat) => (seat.kind === "user" ? [[seat.userId, `Name of ${seat.userId}`]] : []))),
        avatars: Object.fromEntries(table.seats.flatMap((seat) => (seat.kind === "user" ? [[seat.userId, "avatar-01"]] : []))),
        publicKeys: publicKeysOf(table.seats.flatMap((seat) => (seat.kind === "user" ? [seat.userId] : [])))
      }))
    });
    expect(await play.stageToOpen("cup-2026-W50")).toBeUndefined();

    await world.rows(`UPDATE cup_tables SET deal_attempt = 2 WHERE table_no = 3`);
    const later = await play.stageToOpen(CUP_ID);
    expect(later?.tables.map((table) => [table.table.tableNo, table.dealAttempt])).toEqual([
      [1, 0],
      [2, 0],
      [3, 2]
    ]);
  });

  it("a table that has lost a seat row is not handed out to be opened", async () => {
    await started(9);
    await world.rows(`DELETE FROM cup_seats WHERE table_no = 2 AND seat = 3`);

    await expect(play.stageToOpen(CUP_ID)).rejects.toThrow("table 2 of stage 0 does not have its four seats");
  });

  it("a checkpoint is the table's round and its state in one write; the next one replaces it", async () => {
    await started(9);

    await play.saveCheckpoint(key(0, 2), 0, 1, '{"round":1}');
    expect(await world.rows(`SELECT table_no, round_no, state_json FROM cup_checkpoints`)).toEqual([{ table_no: 2, round_no: 1, state_json: '{"round":1}' }]);
    expect((await world.tables()).map((row) => [row.table_no, row.state, row.round_no])).toEqual([
      [1, "seated", 0],
      [2, "running", 1],
      [3, "seated", 0]
    ]);

    await play.saveCheckpoint(key(0, 2), 0, 1, '{"round":1}');
    await play.saveCheckpoint(key(0, 2), 0, 2, '{"round":2}');
    expect(await world.rows(`SELECT table_no, round_no, state_json FROM cup_checkpoints`)).toEqual([{ table_no: 2, round_no: 2, state_json: '{"round":2}' }]);
    expect((await world.tables())[1]).toMatchObject({ state: "running", round_no: 2 });
  });

  it("a checkpoint of a table that does not exist is not written, and one of a table that is complete does not reopen it", async () => {
    await started(9);

    expect(await play.saveCheckpoint(key(0, 9), 0, 1, "{}")).toBe(false);
    await play.saveResult(key(0, 1), 0, { rounds: 7, seats: [], at: NOW });
    expect(await play.saveCheckpoint(key(0, 1), 0, 3, "{}")).toBe(false);

    expect((await world.tables())[0]).toMatchObject({ state: "complete", round_no: 7 });
    expect(await world.rows(`SELECT * FROM cup_checkpoints`)).toEqual([]);
  });

  it("a table's result: points, exact bids, last-round points, places and who was away on its seats, and the table complete; a second result changes nothing", async () => {
    await started(9);
    const seats: PlayedSeat[] = [
      { seat: 0, points: 45, exactBids: 4, lastRoundPoints: 10, place: 2, away: false },
      { seat: 1, points: -15, exactBids: 0, lastRoundPoints: -5, place: 3, away: true },
      { seat: 2, points: 60, exactBids: 5, lastRoundPoints: 15, place: 1 },
      { seat: 3, points: 90, exactBids: 6, lastRoundPoints: 20, place: null }
    ];

    await play.saveResult(key(0, 3), 0, { rounds: 7, seats, at: NOW + 1_000 });

    const written = (await world.seats()).filter((row) => row.table_no === 3);
    expect(written.map((row) => [row.seat, row.points, row.exact_bids, row.last_round_points, row.place, row.advanced, row.away])).toEqual([
      [0, 45, 4, 10, 2, null, null],
      [1, -15, 0, -5, 3, null, 1],
      [2, 60, 5, 15, 1, null, null],
      [3, 90, 6, 20, null, null, null]
    ]);
    expect((await world.tables()).map((row) => [row.table_no, row.state, row.round_no, row.completed_at])).toEqual([
      [1, "seated", 0, null],
      [2, "seated", 0, null],
      [3, "complete", 7, NOW + 1_000]
    ]);
    expect((await world.seats()).filter((row) => row.table_no !== 3).every((row) => row.points === 0 && row.place === null)).toBe(true);

    await play.saveResult(key(0, 3), 0, { rounds: 9, seats: seats.map((seat) => ({ ...seat, points: 1, place: seat.place === null ? null : 1, away: seat.away !== true })), at: NOW + 9_000 });
    expect((await world.seats()).filter((row) => row.table_no === 3)).toEqual(written);
    expect((await world.tables())[2]).toMatchObject({ round_no: 7, completed_at: NOW + 1_000 });
  });

  it("a stage does not end while one of its tables is not complete", async () => {
    await started(9);
    await play.saveResult(key(0, 1), 0, { rounds: 7, seats: [], at: NOW });
    await play.saveResult(key(0, 2), 0, { rounds: 7, seats: [], at: NOW });

    expect(await play.endStage({ cupId: CUP_ID, rev: 2, stage: 0, at: NOW, decide: endWith(NOW) })).toBeUndefined();
    expect(await world.cup()).toMatchObject({ state: "running", rev: 2, stage_idx: 0 });
    expect((await world.stages()).map((row) => row.state)).toEqual(["running", "pending"]);
  });

  it("the end of the heats: who goes on, who is out and in which stage, the final drawn from the seed, one gap away", async () => {
    await started(9);
    const ended = NOW + 700_000;
    await finishTables(0, ended - 10);
    const heats = await world.drawn(0);

    const decision = await play.endStage({ cupId: CUP_ID, rev: 2, stage: 0, at: ended, decide: endWith(ended) });

    if (decision?.kind !== "advance") throw new Error("not an advance");
    // Seat 0 of every table wins; the runners-up are level, so the lucky one is the tie key's.
    const winners = heats.map((table) => (table.seats[0] as cup.UserSeat).userId);
    const runnersUp = heats.map((table) => ({ userId: (table.seats[1] as cup.UserSeat).userId, key: cup.tieKey(SEED, 0, table.tableNo, publicKeyOf((table.seats[1] as cup.UserSeat).userId)) }));
    const lucky = [...runnersUp].sort((a, b) => (a.key < b.key ? -1 : 1))[0]!.userId;
    const through = [...winners, lucky].sort();
    expect(decision.advancers.map((standing) => standing.userId).sort()).toEqual(through);
    expect(await world.cup()).toMatchObject({ state: "running", rev: 3, stage_idx: 1, field_size: 9 });
    expect(await world.stages()).toMatchObject([
      { idx: 0, state: "complete", started_at: NOW + GAP, completed_at: ended },
      { idx: 1, state: "running", started_at: ended + GAP, completed_at: null }
    ]);
    const seats = await world.seats(0);
    expect(seats.filter((row) => row.advanced === 1).map((row) => row.user_id).sort()).toEqual(through);
    expect(seats.filter((row) => row.user_id !== null && row.advanced === 0)).toHaveLength(5);
    expect(seats.filter((row) => row.user_id === null).map((row) => row.advanced)).toEqual([null, null, null]);
    const entries = await world.entries();
    expect(entries.filter((row) => row.state === "playing").map((row) => row.user_id)).toEqual(through);
    expect(entries.filter((row) => row.state === "eliminated").map((row) => row.out_stage)).toEqual([0, 0, 0, 0, 0]);
    expect(await world.drawn(1)).toEqual(cup.draw(SEED, { index: 1, tables: 1 }, keyedPlayers(through)));
    expect(await world.tables(1)).toEqual([{ stage_idx: 1, table_no: 1, state: "seated", round_no: 0, deal_attempt: 0, completed_at: null }]);
    expect((await play.stageToOpen(CUP_ID))?.startsAt).toBe(ended + GAP);
  });

  it("the end of a stage run twice, and by two processes at once, is written once", async () => {
    await started(17);
    await finishTables(0, NOW + 1);
    const other = world.anotherStore().play;

    const outcomes = await Promise.all([
      play.endStage({ cupId: CUP_ID, rev: 2, stage: 0, at: NOW + 10, decide: endWith(NOW + 10) }),
      other.endStage({ cupId: CUP_ID, rev: 2, stage: 0, at: NOW + 20, decide: endWith(NOW + 20) }),
      play.endStage({ cupId: CUP_ID, rev: 2, stage: 0, at: NOW + 30, decide: endWith(NOW + 30) })
    ]);
    const before = { cup: await world.cup(), stages: await world.stages(), seats: await world.seats(), entries: await world.entries() };
    const again = await play.endStage({ cupId: CUP_ID, rev: 2, stage: 0, at: NOW + 40, decide: endWith(NOW + 40) });
    const stale = await play.endStage({ cupId: CUP_ID, rev: 3, stage: 0, at: NOW + 40, decide: endWith(NOW + 40) });

    expect(outcomes.filter((outcome) => outcome !== undefined)).toHaveLength(1);
    expect([again, stale]).toEqual([undefined, undefined]);
    expect(before.cup).toMatchObject({ state: "running", rev: 3, stage_idx: 1 });
    expect(before.seats.filter((row) => row.stage_idx === 1 && row.user_id !== null)).toHaveLength(8);
    expect(before.entries.filter((row) => row.state === "playing")).toHaveLength(8);
    expect({ cup: await world.cup(), stages: await world.stages(), seats: await world.seats(), entries: await world.entries() }).toEqual(before);
  });

  it("the end of the final: the four finalists have the places 1 to 4, and the cup is finished", async () => {
    await started(9);
    await finishTables(0, NOW + 1);
    await play.endStage({ cupId: CUP_ID, rev: 2, stage: 0, at: NOW + 2, decide: endWith(NOW + 2) });
    await finishTables(1, NOW + 3);
    const [final] = await world.drawn(1);

    const decision = await play.endStage({ cupId: CUP_ID, rev: 3, stage: 1, at: NOW + 4, decide: endWith(NOW + 4) });

    const bySeat = final!.seats.map((seat) => (seat as cup.UserSeat).userId);
    expect(decision).toEqual({ kind: "finish", stage: 1, places: bySeat.map((userId, index) => ({ userId, place: index + 1 })) });
    expect(await world.cup()).toMatchObject({ state: "finished", rev: 4, stage_idx: null, field_size: 9 });
    expect((await world.stages()).map((row) => [row.state, row.completed_at])).toEqual([
      ["complete", NOW + 2],
      ["complete", NOW + 4]
    ]);
    const finalists = (await world.entries()).filter((row) => row.state === "finalist");
    expect(finalists.map((row) => [row.user_id, row.final_place]).sort()).toEqual(bySeat.map((userId, index) => [userId, index + 1]).sort());
    expect((await world.entries()).filter((row) => row.state === "playing")).toEqual([]);
    // The conductor is still told of it: it waits for its money.
    expect(await play.cupsInPlay()).toMatchObject([{ cup: { id: CUP_ID, state: "finished", rev: 4 }, stage: undefined }]);
    expect(await play.endStage({ cupId: CUP_ID, rev: 3, stage: 1, at: NOW + 5, decide: endWith(NOW + 5) })).toBeUndefined();
    expect(await play.endStage({ cupId: CUP_ID, rev: 4, stage: 1, at: NOW + 5, decide: endWith(NOW + 5) })).toBeUndefined();
  });

  it("numbers that do not match at the end of a stage: nothing of it is written, and the stage can still be ended when they do", async () => {
    await started(13, 1);
    await finishTables(0, NOW + 1);
    // An entry that plays without ever having been drawn.
    await world.rows(`UPDATE cup_entries SET state = 'playing' WHERE user_id = 'r001'`);
    const before = { cup: await world.cup(), stages: await world.stages(), seats: await world.seats(), entries: await world.entries() };

    const failed = await play.endStage({ cupId: CUP_ID, rev: 2, stage: 0, at: NOW + 2, decide: endWith(NOW + 2) }).catch((error: unknown) => error);

    expect(failed).toBeInstanceOf(CupInvariantError);
    expect((failed as CupInvariantError).problem).toBe("5 entries play, the stage has 4");
    expect({ cup: await world.cup(), stages: await world.stages(), seats: await world.seats(), entries: await world.entries() }).toEqual(before);

    await world.rows(`UPDATE cup_entries SET state = 'no_show' WHERE user_id = 'r001'`);
    expect((await play.endStage({ cupId: CUP_ID, rev: 2, stage: 0, at: NOW + 2, decide: endWith(NOW + 2) }))?.kind).toBe("advance");
  });

  it("an account's standing and the field, read by the cup's other store: playing at a table, out in a stage, finalist with a place", async () => {
    await started(9, 2);
    const entries = world.store;
    const [first] = await world.drawn(0);
    const winner = (first!.seats[0] as cup.UserSeat).userId;
    const third = (first!.seats[2] as cup.UserSeat).userId;

    expect(await entries.field(CUP_ID)).toEqual({ entries: 11, checkedIn: 9 });
    expect((await entries.account({ cupId: CUP_ID, userId: winner })).standing).toEqual({ kind: "playing", stage: 0, tableNo: 1 });
    expect((await entries.account({ cupId: CUP_ID, userId: "r001" })).standing).toBeUndefined();

    await finishTables(0, NOW + 1);
    await play.endStage({ cupId: CUP_ID, rev: 2, stage: 0, at: NOW + 2, decide: endWith(NOW + 2) });
    expect((await entries.account({ cupId: CUP_ID, userId: winner })).standing).toEqual({ kind: "playing", stage: 1, tableNo: 1 });
    expect((await entries.account({ cupId: CUP_ID, userId: third })).standing).toEqual({ kind: "eliminated", stage: 0 });

    await finishTables(1, NOW + 3);
    await play.endStage({ cupId: CUP_ID, rev: 3, stage: 1, at: NOW + 4, decide: endWith(NOW + 4) });
    const place = (await world.entries()).find((row) => row.user_id === winner)!.final_place;
    expect((await entries.account({ cupId: CUP_ID, userId: winner })).standing).toEqual({ kind: "finalist", place });
    expect(await entries.field(CUP_ID)).toEqual({ entries: 11, checkedIn: 9 });
    expect((await entries.currentCup())?.state).toBe("finished");
  });

  // ---- settlement ----

  let ledgerRows = 0;
  const ledger = (userId: string, reason: string, ref: string, delta: number): Promise<unknown[]> =>
    world.rows(`INSERT INTO coin_ledger (id, user_id, delta, reason, ref, created_at) VALUES ($1, $2, $3, $4, $5, 1)`, [`test-row-${(ledgerRows += 1)}`, userId, delta, reason, ref]);
  const never = (): never => {
    throw new Error("The decision was asked for.");
  };

  /** A field of nine and two who did not check in, played to the end of its final: the cup is finished at revision 4. Returns the finalists, champion first. */
  async function finishedCup(): Promise<string[]> {
    await started(9, 2);
    await finishTables(0, NOW + 1);
    await play.endStage({ cupId: CUP_ID, rev: 2, stage: 0, at: NOW + 2, decide: endWith(NOW + 2) });
    await finishTables(1, NOW + 3);
    await play.endStage({ cupId: CUP_ID, rev: 3, stage: 1, at: NOW + 4, decide: endWith(NOW + 4) });
    const finalists = (await world.entries()).filter((row) => row.state === "finalist").sort((a, b) => a.final_place! - b.final_place!);
    return finalists.map((row) => row.user_id);
  }

  /** A field of eight and two who did not check in: the cup is cancelled at revision 2. */
  async function cancelledCup(): Promise<void> {
    await world.seedEntries(8, 2);
    await play.start({ cupId: CUP_ID, rev: 1, decide: startWith() });
  }

  const prizesOf = (): Promise<{ user_id: string; prize: number }[]> => world.rows(`SELECT user_id, prize FROM cup_entries WHERE cup_id = $1 AND prize IS NOT NULL ORDER BY prize DESC`, [CUP_ID]);

  it("a finished cup as its settlement reads it: its own fee and guarantee, every entry with its place, and every ledger row of this cup and of no other", async () => {
    const finalists = await finishedCup();
    await world.rows(`UPDATE cups SET entry_fee = 700, guarantee = 5000 WHERE id = $1`, [CUP_ID]);
    await world.rows(`UPDATE cup_entries SET attempt = 2 WHERE cup_id = $1 AND user_id = 'c001'`, [CUP_ID]);
    await world.rows(`INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at) VALUES ('stranger', 'Stranger', 'stranger', 'scrypt$fake', 'avatar-01', 1, 1)`);
    await ledger("c001", "cup_entry", `${CUP_ID}:1`, -700);
    await ledger("c001", "cup_refund", `${CUP_ID}:1`, 700);
    await ledger("c001", "cup_entry", `${CUP_ID}:2`, -700);
    await ledger("r001", "cup_entry", `${CUP_ID}:1`, -650);
    await ledger(finalists[0]!, "cup_prize", CUP_ID, 4000);
    await ledger("stranger", "cup_entry", `${CUP_ID}:3`, -1);
    await ledger("stranger", "cup_prize", CUP_ID, 2);
    // None of these is a row of this cup: another cup's, one whose id only begins like this one's, another reason, a key of the wrong kind.
    await ledger("c001", "cup_entry", "cup-2026-W50:1", -11);
    await ledger("c001", "cup_refund", "cup-2026-W50:1", 11);
    await ledger("c001", "cup_prize", "cup-2026-W50", 12);
    await ledger("c002", "cup_entry", `${CUP_ID}0:1`, -13);
    await ledger("c002", "cup_prize", `${CUP_ID}0`, 14);
    await ledger("c002", "signup", "c002", 5000);
    await ledger("c002", "mp_entry", `${CUP_ID}:1`, -15);
    await ledger("c003", "cup_prize", `${CUP_ID}:1`, 16);
    await ledger("c003", "cup_entry", CUP_ID, -17);
    // Nor is an entry of another cup an entry of this one: not of an account that is in both, not of one that is only there.
    await world.rows(
      `INSERT INTO cups (id, game, local_start, tz, starts_at, state, entry_fee, guarantee, seed, seed_commit, cancel_reason)
       VALUES ('cup-2026-W50', 'poker', '2026-12-12T10:00', 'Europe/Riga', 1, 'paid', 700, 5000, 'aa', 'bb', NULL)`
    );
    await world.rows(`INSERT INTO cup_entries (cup_id, user_id, attempt, state, out_stage) VALUES ('cup-2026-W50', 'c001', 7, 'eliminated', 0), ('cup-2026-W50', 'stranger', 1, 'no_show', NULL)`);
    const seen: cup.SettlementFacts[] = [];

    const decision = await play.settle({
      cupId: CUP_ID,
      rev: 4,
      decide: (facts) => {
        seen.push(facts);
        return { kind: "wait", fees: [{ userId: "a", attempt: 1, amount: 1 }, { userId: "b", attempt: 1, amount: 1 }, { userId: "c", attempt: 1, amount: 1 }] };
      }
    });

    expect(decision).toEqual({ kind: "wait", fees: [{ userId: "a", attempt: 1, amount: 1 }, { userId: "b", attempt: 1, amount: 1 }, { userId: "c", attempt: 1, amount: 1 }] });
    const rows = await world.rows<{ user_id: string; attempt: number; state: cup.EntryState; final_place: number | null }>(
      `SELECT user_id, attempt, state, final_place FROM cup_entries WHERE cup_id = $1 ORDER BY user_id`,
      [CUP_ID]
    );
    expect(rows).toHaveLength(11);
    expect(seen).toEqual([
      {
        cup: { state: "finished", entryFee: 700, guarantee: 5000 },
        entries: rows.map((row) => ({ userId: row.user_id, attempt: row.attempt, state: row.state, finalPlace: row.final_place })),
        ledger: expect.any(Array)
      }
    ]);
    const { entries } = seen[0]!;
    expect(entries.find((row) => row.userId === "c001")?.attempt).toBe(2);
    expect(entries.filter((row) => row.state === "finalist").sort((a, b) => a.finalPlace! - b.finalPlace!).map((row) => [row.userId, row.finalPlace])).toEqual(
      finalists.map((userId, index) => [userId, index + 1])
    );
    expect(entries.filter((row) => row.state === "no_show").map((row) => [row.userId, row.finalPlace])).toEqual([
      ["r001", null],
      ["r002", null]
    ]);
    const byUser = (a: cup.CupLedgerRow, b: cup.CupLedgerRow): number => JSON.stringify([a.userId, a.reason, a]).localeCompare(JSON.stringify([b.userId, b.reason, b]));
    const written: cup.CupLedgerRow[] = [
        { reason: "cup_entry", userId: "c001", attempt: 1, delta: -700 },
        { reason: "cup_refund", userId: "c001", attempt: 1, delta: 700 },
        { reason: "cup_entry", userId: "c001", attempt: 2, delta: -700 },
        { reason: "cup_entry", userId: "r001", attempt: 1, delta: -650 },
        { reason: "cup_prize", userId: finalists[0]!, delta: 4000 },
        { reason: "cup_entry", userId: "stranger", attempt: 3, delta: -1 },
        { reason: "cup_prize", userId: "stranger", delta: 2 }
    ];
    expect([...seen[0]!.ledger].sort(byUser)).toEqual(written.sort(byUser));
    // Reading settles nothing, and what was read holds no seed.
    expect(await world.cup()).toMatchObject({ state: "finished", rev: 4 });
    expect(JSON.stringify(seen)).not.toContain(Buffer.from(SEED).toString("hex"));
  });

  it("the ledger rows of a cup are handed over in one order, whatever order they were written in", async () => {
    await cancelledCup();
    for (const userId of ["c003", "r001", "c001", "c002"]) {
      await ledger(userId, "cup_entry", `${CUP_ID}:1`, -5);
    }
    await ledger("c002", "cup_refund", `${CUP_ID}:1`, 5);
    await ledger("c002", "cup_entry", `${CUP_ID}:2`, -5);
    const seen: cup.CupLedgerRow[][] = [];

    await play.settle({
      cupId: CUP_ID,
      rev: 2,
      decide: (facts) => {
        seen.push([...facts.ledger]);
        return { kind: "wait", fees: [] };
      }
    });

    expect(seen[0]!.map((row) => [row.userId, row.reason, "attempt" in row ? row.attempt : null])).toEqual([
      ["c001", "cup_entry", 1],
      ["c002", "cup_entry", 1],
      ["c002", "cup_refund", 1],
      ["c002", "cup_entry", 2],
      ["c003", "cup_entry", 1],
      ["r001", "cup_entry", 1]
    ]);
  });

  it.each<[string, cup.Settlement]>([
    ["prizes are still to be paid", { kind: "pay", prizes: [{ userId: "c001", place: 1, amount: 5 }] }],
    ["fees are still to be returned", { kind: "refund", fees: [{ userId: "c001", attempt: 1, amount: 5 }] }],
    ["it must wait", { kind: "wait", fees: [{ userId: "a", attempt: 1, amount: 1 }] }],
    ["it must stop", { kind: "stop", problem: "the numbers do not fit" }]
  ])("a decision that %s is handed back and nothing is written: the cup stays finished at its revision", async (_what, decided) => {
    await finishedCup();
    const before = { cup: await world.cup(), entries: await world.entries(), prizes: await prizesOf() };

    expect(await play.settle({ cupId: CUP_ID, rev: 4, decide: () => decided })).toEqual(decided);

    expect({ cup: await world.cup(), entries: await world.entries(), prizes: await prizesOf() }).toEqual(before);
    expect(before.cup).toMatchObject({ state: "finished", rev: 4 });
  });

  it("a decision that the cup is paid: it is paid at the next revision, each finalist's entry holds its prize, and there is nothing left to settle", async () => {
    const finalists = await finishedCup();
    const prizes = finalists.map((userId, index) => ({ userId, place: index + 1, amount: 1000 - 100 * index }));

    const decision = await play.settle({ cupId: CUP_ID, rev: 4, decide: () => ({ kind: "paid", pool: 3400, prizes }) });

    expect(decision).toEqual({ kind: "paid", pool: 3400, prizes });
    expect(await world.cup()).toMatchObject({ state: "paid", rev: 5, stage_idx: null, field_size: 9, cancel_reason: null, seed: Buffer.from(SEED).toString("hex") });
    expect(await prizesOf()).toEqual(prizes.map((prize) => ({ user_id: prize.userId, prize: prize.amount })));
    expect(await play.cupsInPlay()).toEqual([]);
    // Asked again, at the old revision or the new one: the cup is paid, and nobody is asked to decide.
    expect(await play.settle({ cupId: CUP_ID, rev: 4, decide: never })).toBeUndefined();
    expect(await play.settle({ cupId: CUP_ID, rev: 5, decide: never })).toBeUndefined();
    expect(await world.cup()).toMatchObject({ state: "paid", rev: 5 });
  });

  it("a decision that the cup is refunded: it is refunded at the next revision and keeps its reason, and there is nothing left to settle", async () => {
    await cancelledCup();
    expect(await play.cupsInPlay()).toMatchObject([{ cup: { id: CUP_ID, state: "cancelled", rev: 2, cancelReason: "below_min_field" }, stage: undefined }]);
    const seen: cup.SettlementFacts[] = [];

    const decision = await play.settle({
      cupId: CUP_ID,
      rev: 2,
      decide: (facts) => {
        seen.push(facts);
        return { kind: "refunded" };
      }
    });

    expect(decision).toEqual({ kind: "refunded" });
    expect(seen[0]?.cup).toEqual({ state: "cancelled", entryFee: cup.CUP_CONFIG.entryFee, guarantee: cup.CUP_CONFIG.guarantee });
    expect(seen[0]?.entries).toHaveLength(10);
    expect(await world.cup()).toMatchObject({ state: "refunded", rev: 3, stage_idx: null, cancel_reason: "below_min_field", seed: Buffer.from(SEED).toString("hex") });
    expect(await play.cupsInPlay()).toEqual([]);
    expect(await play.settle({ cupId: CUP_ID, rev: 2, decide: never })).toBeUndefined();
    expect(await play.settle({ cupId: CUP_ID, rev: 3, decide: never })).toBeUndefined();
  });

  it("a cup is settled only at the revision the caller read, and only when it is finished or cancelled", async () => {
    await started(9);
    // Running: there is nothing to settle.
    expect(await play.settle({ cupId: CUP_ID, rev: 2, decide: never })).toBeUndefined();
    await finishTables(0, NOW + 1);
    await play.endStage({ cupId: CUP_ID, rev: 2, stage: 0, at: NOW + 2, decide: endWith(NOW + 2) });
    await finishTables(1, NOW + 3);
    await play.endStage({ cupId: CUP_ID, rev: 3, stage: 1, at: NOW + 4, decide: endWith(NOW + 4) });

    expect(await play.settle({ cupId: CUP_ID, rev: 3, decide: never })).toBeUndefined();
    expect(await play.settle({ cupId: CUP_ID, rev: 5, decide: never })).toBeUndefined();
    expect(await play.settle({ cupId: "cup-2026-W50", rev: 4, decide: never })).toBeUndefined();
    expect(await world.cup()).toMatchObject({ state: "finished", rev: 4 });
  });

  const paying = (userIds: readonly string[]): cup.Settlement => ({ kind: "paid", pool: 4, prizes: userIds.map((userId, index) => ({ userId, place: index + 1, amount: 1 })) });

  it.each<[string, (finalists: string[], out: string) => cup.Settlement, string]>([
    ["names someone who has no entry", (finalists) => paying([...finalists.slice(0, 3), "c999"]), "the finalists' prizes: 3 rows written, 4 decided"],
    ["names someone who went out before the final", (finalists, out) => paying([...finalists.slice(0, 3), out]), "the finalists' prizes: 3 rows written, 4 decided"],
    ["says a finished cup is refunded", () => ({ kind: "refunded" }), "the cup: 0 rows written, 1 decided"]
  ])("a decision that %s is not written at all: the cup stays finished, with no prize on any entry", async (_what, decide, problem) => {
    const finalists = await finishedCup();
    const out = (await world.entries()).find((row) => row.state === "eliminated")!.user_id;

    const failed = await play.settle({ cupId: CUP_ID, rev: 4, decide: () => decide(finalists, out) }).catch((error: unknown) => error);

    expect(failed).toBeInstanceOf(CupInvariantError);
    expect((failed as CupInvariantError).problem).toBe(problem);
    expect(await world.cup()).toMatchObject({ state: "finished", rev: 4 });
    expect(await prizesOf()).toEqual([]);
  });

  it("a decision that says a cancelled cup is paid is not written at all", async () => {
    await cancelledCup();

    const failed = await play.settle({ cupId: CUP_ID, rev: 2, decide: () => ({ kind: "paid", pool: 0, prizes: [] }) }).catch((error: unknown) => error);

    expect(failed).toBeInstanceOf(CupInvariantError);
    expect((failed as CupInvariantError).problem).toBe("the cup: 0 rows written, 1 decided");
    expect(await world.cup()).toMatchObject({ state: "cancelled", rev: 2 });
  });

  it("two processes that settle the same cup at once: one decides and writes, the other is told nothing", async () => {
    const finalists = await finishedCup();
    const prizes = finalists.map((userId, index) => ({ userId, place: index + 1, amount: 40 - index }));
    const other = world.anotherStore().play;
    let asked = 0;
    const decide = (): cup.Settlement => {
      asked += 1;
      return { kind: "paid", pool: 154, prizes };
    };

    const results = await Promise.all([play.settle({ cupId: CUP_ID, rev: 4, decide }), other.settle({ cupId: CUP_ID, rev: 4, decide }), play.settle({ cupId: CUP_ID, rev: 4, decide })]);

    expect(results.filter((result) => result !== undefined)).toEqual([{ kind: "paid", pool: 154, prizes }]);
    expect(asked).toBe(1);
    expect(await world.cup()).toMatchObject({ state: "paid", rev: 5 });
    expect(await prizesOf()).toHaveLength(4);
  });

  it("opens check-in before any of this, with the seed the test named", async () => {
    await world.jumpTo(OPENS);
    expect(await world.seed()).toEqual(SEED);
  });

  describe("who conducts: one process holds the lease", () => {
    const TTL = 15_000;
    const lease = (store: CupPlayStore, owner: string, now: number) => store.lease({ owner, now, ttlMs: TTL });
    const row = async (): Promise<unknown> => (await world.rows(`SELECT owner, expires_at::float8 AS expires_at, alive_at::float8 AS alive_at FROM cup_conductor`))[0];
    // The conductor of the world itself is stopped and its row gone: these are the only processes.
    beforeEach(async () => {
      await world.stopCup();
      await world.rows(`DELETE FROM cup_conductor`);
    });

    it("the first to ask takes it; nobody was alive before", async () => {
      expect(await lease(play, "a", 1_000)).toEqual({ held: true, kept: false, aliveBefore: undefined });
      expect(await row()).toEqual({ owner: "a", expires_at: 1_000 + TTL, alive_at: 1_000 });
    });

    it("its owner keeps it with every pass and says when it was alive last; another is refused while it runs", async () => {
      const other = world.anotherStore().play;
      await lease(play, "a", 1_000);
      expect(await lease(other, "b", 2_000)).toEqual({ held: false });
      expect(await lease(play, "a", 3_000)).toEqual({ held: true, kept: true, aliveBefore: 1_000 });
      expect(await lease(other, "b", 3_000 + TTL - 1)).toEqual({ held: false });
      expect(await row()).toEqual({ owner: "a", expires_at: 3_000 + TTL, alive_at: 3_000 });
    });

    it("once it has run out, another takes it over and is told when the last one was alive; the last one is refused from then on", async () => {
      const other = world.anotherStore().play;
      await lease(play, "a", 1_000);
      expect(await lease(other, "b", 1_000 + TTL)).toEqual({ held: true, kept: false, aliveBefore: 1_000 });
      expect(await lease(play, "a", 1_000 + TTL + 1)).toEqual({ held: false });
    });

    it("an owner that is late but not overtaken keeps it", async () => {
      await lease(play, "a", 1_000);
      expect(await lease(play, "a", 1_000 + 10 * TTL)).toEqual({ held: true, kept: true, aliveBefore: 1_000 });
    });

    it("a process that stops gives it up at once, alive until that instant", async () => {
      const other = world.anotherStore().play;
      await lease(play, "a", 1_000);
      await play.release("a", 4_000);
      // Only its owner gives it up.
      await other.release("b", 4_500);
      expect(await lease(other, "b", 5_000)).toEqual({ held: true, kept: false, aliveBefore: 4_000 });
      await play.release("a", 5_500);
      expect(await row()).toEqual({ owner: "b", expires_at: 5_000 + TTL, alive_at: 5_000 });
    });

    it("two that take it at once: one has it", async () => {
      const others = [world.anotherStore().play, world.anotherStore().play, world.anotherStore().play];
      const results = await Promise.all(others.map((store, index) => lease(store, `p${index}`, 1_000)));
      expect(results.filter((result) => result.held)).toHaveLength(1);
    });
  });

  describe("a table opened by a server claims the next deal attempt first", () => {
    /** A started cup, whose conductor is "me" alone: the world's own is stopped. */
    async function startedAndMine(): Promise<void> {
      await started(9);
      await world.stopCup();
      await world.rows(`DELETE FROM cup_conductor`);
      await play.lease({ owner: "me", now: NOW, ttlMs: 15_000 });
    }

    it("the attempt is raised and saved, and the checkpoint is handed over with it; none before the first round is saved", async () => {
      await startedAndMine();
      expect(await play.claimTable(key(0, 2), { seen: 0, owner: "me" })).toEqual({ dealAttempt: 1, checkpoint: undefined });
      expect(await play.saveCheckpoint(key(0, 2), 1, 1, '{"round":1}')).toBe(true);

      expect(await play.claimTable(key(0, 2), { seen: 1, owner: "me" })).toEqual({ dealAttempt: 2, checkpoint: { round: 1 } });
      expect((await world.tables()).map((row) => [row.table_no, row.deal_attempt])).toEqual([
        [1, 0],
        [2, 2],
        [3, 0]
      ]);
    });

    it("the seats that play with Lightning are the first claim's: a later one is told them and changes nothing", async () => {
      await startedAndMine();
      expect(await play.claimTable(key(0, 2), { seen: 0, owner: "me", lightningSeats: [0, 2] })).toEqual({ dealAttempt: 1, checkpoint: undefined, lightningSeats: [0, 2] });
      expect(await play.claimTable(key(0, 2), { seen: 1, owner: "me", lightningSeats: [] })).toMatchObject({ dealAttempt: 2, lightningSeats: [0, 2] });

      // Nobody owned it then: that is remembered too.
      await play.claimTable(key(0, 1), { seen: 0, owner: "me", lightningSeats: [] });
      expect(await play.claimTable(key(0, 1), { seen: 1, owner: "me", lightningSeats: [1] })).toMatchObject({ lightningSeats: [] });
    });

    it("the teams that play with Crystal Eye are the first claim's: a later one is told them, changes nothing, and can add nobody", async () => {
      await startedAndMine();
      expect(await play.claimTable(key(0, 2), { seen: 0, owner: "me", eyeTeams: [0, null, 1, 0] })).toEqual({ dealAttempt: 1, eyeTeams: [0, null, 1, 0] });
      expect(await play.claimTable(key(0, 2), { seen: 1, owner: "me" })).toMatchObject({ dealAttempt: 2, eyeTeams: [0, null, 1, 0] });
      expect(await play.claimTable(key(0, 2), { seen: 2, owner: "me", eyeTeams: [null, 0, null, null] })).toMatchObject({ eyeTeams: [0, null, 1, 0] });

      // Nobody had it then: that is remembered too.
      const nobody = [null, null, null, null] as const;
      await play.claimTable(key(0, 1), { seen: 0, owner: "me", eyeTeams: nobody });
      expect(await play.claimTable(key(0, 1), { seen: 1, owner: "me", eyeTeams: [0, 0, 0, 0] })).toMatchObject({ eyeTeams: nobody });
    });

    it("the release before Crystal Eye claims a table without a word of it: the next claim finds it as it was, and a table that one opened first has none", async () => {
      /** The claim as release 10.0 writes it. */
      const byTheReleaseBefore = (tableNo: number): Promise<unknown[]> =>
        world.rows(
          `UPDATE cup_tables t SET deal_attempt = t.deal_attempt + 1, lightning_seats = COALESCE(t.lightning_seats, $1::jsonb)
            WHERE t.cup_id = $2 AND t.stage_idx = 0 AND t.table_no = $3 AND t.state <> 'complete' RETURNING t.deal_attempt`,
          ["[]", CUP_ID, tableNo]
        );
      await startedAndMine();
      await play.claimTable(key(0, 2), { seen: 0, owner: "me", eyeTeams: [0, null, 1, 0] });
      expect(await byTheReleaseBefore(2)).toEqual([{ deal_attempt: 2 }]);
      expect(await play.claimTable(key(0, 2), { seen: 2, owner: "me" })).toMatchObject({ dealAttempt: 3, eyeTeams: [0, null, 1, 0] });

      expect(await byTheReleaseBefore(1)).toEqual([{ deal_attempt: 1 }]);
      expect((await play.claimTable(key(0, 1), { seen: 1, owner: "me" }))?.eyeTeams).toBeUndefined();
    });

    it("a claim made from an attempt that is no longer the table's gets nothing: someone opened it since", async () => {
      await startedAndMine();
      await play.claimTable(key(0, 1), { seen: 0, owner: "me" });
      expect(await play.claimTable(key(0, 1), { seen: 0, owner: "me" })).toBeUndefined();
      expect((await world.tables())[0]?.deal_attempt).toBe(1);
    });

    it("a process that does not hold the lease claims nothing, and a complete table is never claimed", async () => {
      await startedAndMine();
      expect(await play.claimTable(key(0, 1), { seen: 0, owner: "someone else" })).toBeUndefined();
      await play.saveResult(key(0, 3), 0, { rounds: 7, seats: [], at: NOW });
      expect(await play.claimTable(key(0, 3), { seen: 0, owner: "me" })).toBeUndefined();
      expect((await world.tables()).map((row) => row.deal_attempt)).toEqual([0, 0, 0]);
    });

    it("a checkpoint or a result of an attempt the table has left behind is not written, and says so", async () => {
      await startedAndMine();
      await play.claimTable(key(0, 1), { seen: 0, owner: "me" });
      await play.claimTable(key(0, 1), { seen: 1, owner: "me" });

      expect(await play.saveCheckpoint(key(0, 1), 1, 1, '{"stale":true}')).toBe(false);
      expect(await play.saveResult(key(0, 1), 1, { rounds: 7, seats: [{ seat: 0, points: 99, exactBids: 1, lastRoundPoints: 1, place: 1 }], at: NOW })).toBe(false);
      expect(await world.rows(`SELECT * FROM cup_checkpoints`)).toEqual([]);
      expect((await world.tables())[0]).toMatchObject({ state: "seated", round_no: 0, deal_attempt: 2 });
      expect((await world.seats(0)).every((seat) => seat.points === 0)).toBe(true);

      // The attempt that holds the table writes, and a result written again is still its own.
      expect(await play.saveCheckpoint(key(0, 1), 2, 1, '{"round":1}')).toBe(true);
      expect(await play.saveResult(key(0, 1), 2, { rounds: 7, seats: [], at: NOW })).toBe(true);
      expect(await play.saveResult(key(0, 1), 2, { rounds: 7, seats: [], at: NOW })).toBe(true);
      expect(await play.saveResult(key(0, 1), 1, { rounds: 7, seats: [], at: NOW })).toBe(false);
    });

    it("the tables to open are those of the stage that are not complete", async () => {
      await startedAndMine();
      await play.saveResult(key(0, 2), 0, { rounds: 7, seats: [], at: NOW });
      expect((await play.stageToOpen(CUP_ID))?.tables.map((table) => table.table.tableNo)).toEqual([1, 3]);
    });
  });

  describe("a cup that cannot go on, and a cup that was stopped", () => {
    it("a running cup is cancelled with its reason at the revision read, once; its stage index is gone and its fees wait for the refund", async () => {
      await started(9);
      expect(await play.cancel({ cupId: CUP_ID, rev: 1, reason: "server_down" })).toBe(false);
      expect(await play.cancel({ cupId: CUP_ID, rev: 2, reason: "server_down" })).toBe(true);
      expect(await play.cancel({ cupId: CUP_ID, rev: 3, reason: "server_down" })).toBe(false);
      expect(await world.cup()).toMatchObject({ state: "cancelled", rev: 3, stage_idx: null, cancel_reason: "server_down" });
      expect(await play.cupsInPlay()).toMatchObject([{ cup: { state: "cancelled", cancelReason: "server_down" }, stage: undefined }]);
    });

    it("a cup in check-in whose start was missed is cancelled too; a finished one is not", async () => {
      await world.seedEntries(9);
      expect(await play.cancel({ cupId: CUP_ID, rev: 1, reason: "start_missed" })).toBe(true);
      expect(await world.cup()).toMatchObject({ state: "cancelled", cancel_reason: "start_missed" });
    });

    it("a finished cup is not cancelled", async () => {
      await world.finishedCup();
      const { rev } = await world.cup();
      expect(await play.cancel({ cupId: CUP_ID, rev, reason: "server_down" })).toBe(false);
      expect(await world.cup()).toMatchObject({ state: "finished", cancel_reason: null });
    });

    it("a stopped cup says why, to the conductor of every process after it", async () => {
      await started(9);
      expect((await play.cupsInPlay())[0]?.halted).toBeNull();
      await play.halt(CUP_ID, "5 entries play, the stage has 4");
      expect((await world.anotherStore().play.cupsInPlay())[0]).toMatchObject({ cup: { id: CUP_ID, state: "running" }, halted: "5 entries play, the stage has 4" });
    });
  });
});
