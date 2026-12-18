import { cup } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { parseCheckpoint, type CupTableCheckpoint } from "../../src/cup/tableCheckpoint.js";
import {
  expectedDeal,
  FOUR,
  handsOf,
  hex,
  MOVE_CLOCK,
  openTable,
  OTHER_SEED,
  PACE,
  playOut,
  playWith,
  restoreTable,
  SEED,
  tilesIn,
  turnOf,
  userAt,
  type TableOptions,
  type Tile,
  type World
} from "./tableWorld.js";

type GameEvent = World["updates"][number]["events"][number]["event"];

const eventsOf = (world: World, from = 0): GameEvent[] =>
  world.updates.slice(from).flatMap((update) => update.events.map((entry) => entry.event));
const typesOf = (world: World, from = 0): string[] => eventsOf(world, from).map((event) => event.type);
const bySeat = (deck: readonly Tile[]): Tile[][] => [0, 1, 2, 3].map((seat) => deck.slice(seat * 7, seat * 7 + 7));
const controlsOf = (world: World): string[] =>
  world.table.publicView().seats.map((seat) => (seat.kind === "user" ? seat.control : "bot"));

/** Who acts for themselves in a scripted match; the rest are left to the clock. */
const ACTIVE = ["ann", "ben"];

/** Plays a started table until `rounds` checkpoints were handed out, and returns the last as the database would hold it. */
function checkpointAfter(world: World, rounds: number, players: readonly string[] = []): string {
  playWith(world, players, () => world.checkpoints.length === rounds);
  return JSON.stringify(world.checkpoints[rounds - 1]);
}

function uninterrupted(players: readonly string[], options: TableOptions = {}): cup.MatchResult {
  const world = openTable(options);
  world.table.start();
  playWith(world, players, () => world.table.state() === "complete");
  return world.table.result()!;
}

describe("a checkpoint after every round but the last", () => {
  it("is handed out when a round ends; the last round gives the result instead", () => {
    const world = openTable();
    world.table.start();

    playOut(world);

    expect(world.checkpoints.map((checkpoint) => checkpoint.rounds.length)).toEqual([1, 2]);
    expect(world.results).toHaveLength(1);
    expect(world.checkpoints[1]!.rounds[0]).toEqual(world.checkpoints[0]!.rounds[0]);
    expect(world.results[0]!.rounds.slice(0, 2)).toEqual(world.checkpoints[1]!.rounds);
  });

  it("names its table and says who sits where under what control; a bot's seat has no control", () => {
    const world = openTable({ people: ["ann", "ben", "cid", null] });
    world.table.start();
    playWith(world, ["ann"], () => world.checkpoints.length === 1);

    const checkpoint = world.checkpoints[0]!;

    expect(checkpoint).toMatchObject({ v: 1, cupId: "cup-2026-W51", stage: 0, tableNo: 7 });
    expect(checkpoint.seats).toEqual([
      { kind: "user", seat: 0, userId: "ann", control: { control: "player", timeoutsInARow: 0 } },
      { kind: "user", seat: 1, userId: "ben", control: { control: "autopilot" } },
      { kind: "user", seat: 2, userId: "cid", control: { control: "autopilot" } },
      { kind: "filler", seat: 3 }
    ]);
  });

  it("is plain JSON: what comes back from a string is what was handed out, and it is valid", () => {
    const world = openTable();
    world.table.start();
    const json = checkpointAfter(world, 1, ACTIVE);

    expect(JSON.parse(json)).toEqual(world.checkpoints[0]);
    expect(parseCheckpoint(JSON.parse(json))).toEqual(JSON.parse(json));
    expect(parseCheckpoint(world.checkpoints[0])).toEqual(JSON.parse(json));
  });

  it("holds no seed and no tile in anyone's hand", () => {
    const world = openTable();
    world.table.start();
    const json = checkpointAfter(world, 2, ACTIVE);
    const checkpoint = world.checkpoints[1]!;

    expect(json).not.toContain(hex(SEED));
    for (const round of [1, 2, 3]) {
      for (const attempt of [0, 1, 2]) {
        expect(json).not.toContain(cup.dealSeed(SEED, 0, 7, round, attempt));
      }
    }
    expect(json).not.toMatch(/"seed"|[0-9a-f]{64}/);
    expect(checkpoint.game.coreState.players.map((player) => player.hand)).toEqual([[], [], [], []]);
    expect(checkpoint.game.coreState.phase).toBe("roundEnd");
  });

  it("the next round is not dealt until the checkpoint is said to be saved, however long that takes", () => {
    const world = openTable({ holdCheckpoints: true });
    world.table.start();
    world.clock.runUntil(() => world.checkpoints.length === 1);
    const updates = world.updates.length;

    world.clock.advance(20 * MOVE_CLOCK);

    expect(world.clock.pendingTimers()).toBe(0);
    expect(world.table.state()).toBe("running");
    expect(world.table.publicView().game).toMatchObject({ phase: "roundEnd", currentRound: 1 });
    expect(world.updates).toHaveLength(updates);
    expect(world.checkpoints).toHaveLength(1);
  });

  it("once it is saved the next round is dealt at once and its first turn opens one bot pace later", () => {
    const world = openTable({ holdCheckpoints: true });
    world.table.start();
    world.clock.runUntil(() => world.checkpoints.length === 1);
    world.clock.advance(5_000);
    const from = world.updates.length;

    world.table.checkpointSaved(1);

    expect(world.table.publicView().game).toMatchObject({ phase: "bidding", currentRound: 2 });
    expect(world.table.publicView().seats.map((seat) => seat.handCount)).toEqual([7, 7, 7, 7]);
    expect(typesOf(world, from)).toEqual(["ROUND_RESULT"]);
    world.clock.advance(PACE.botPaceMs - 1);
    expect(typesOf(world, from)).toEqual(["ROUND_RESULT"]);
    world.clock.advance(1);
    expect(typesOf(world, from)).toEqual(["ROUND_RESULT", "TURN_STARTED"]);
  });

  it("saying it for another round, twice, or when none is awaited changes nothing", () => {
    const world = openTable({ holdCheckpoints: true });
    world.table.checkpointSaved(1);
    world.table.start();
    world.table.checkpointSaved(1);
    world.clock.runUntil(() => world.checkpoints.length === 1);
    const sight = (): string => JSON.stringify([world.table.publicView(), world.updates.length, world.clock.pendingTimers()]);
    const waiting = sight();

    world.table.checkpointSaved(0);
    world.table.checkpointSaved(2);
    expect(sight()).toBe(waiting);

    world.table.checkpointSaved(1);
    const dealt = sight();
    world.table.checkpointSaved(1);
    expect(sight()).toBe(dealt);
    expect(world.table.publicView().game.currentRound).toBe(2);
  });
});

describe("a table rebuilt from a checkpoint", () => {
  it.each([1, 2])("after round %i, with the same deal attempt, ends exactly as the table that was never interrupted", (rounds) => {
    const whole = uninterrupted(ACTIVE);
    const interrupted = openTable();
    interrupted.table.start();
    const json = checkpointAfter(interrupted, rounds, ACTIVE);
    interrupted.table.dispose();

    const rebuilt = restoreTable(json);
    expect(rebuilt.table.publicView().game).toMatchObject({ phase: "bidding", currentRound: rounds + 1 });
    rebuilt.table.start();
    playWith(rebuilt, ACTIVE, () => rebuilt.table.state() === "complete");

    expect(rebuilt.checkpoints.map((checkpoint) => checkpoint.rounds.length)).toEqual(rounds === 1 ? [2] : []);
    expect(rebuilt.table.result()).toEqual(whole);
    expect(rebuilt.table.publicView().seats.map((seat) => seat.points)).toEqual(whole.seats.map((seat) => seat.points));
  });

  it.each([1, 2])("after round %i with nobody at the table ends as the uninterrupted table too", (rounds) => {
    const whole = uninterrupted([]);
    const interrupted = openTable();
    interrupted.table.start();
    const json = checkpointAfter(interrupted, rounds);

    const rebuilt = restoreTable(json);
    rebuilt.table.start();

    expect(playOut(rebuilt)).toEqual(whole);
    expect(typesOf(rebuilt).filter((type) => type === "ROUND_RESULT")).toHaveLength(3 - rounds);
  });

  it.each([1, 2])("after round %i as recovery rebuilds it deals the interrupted round anew, from the next deal attempt", (rounds) => {
    const interrupted = openTable();
    interrupted.table.start();
    const json = checkpointAfter(interrupted, rounds, ACTIVE);
    const next = rounds + 1;

    const rebuilt = restoreTable(json, { dealAttempt: 1 });

    expect(rebuilt.table.state()).toBe("seated");
    expect(rebuilt.table.publicView().game).toMatchObject({ phase: "bidding", currentRound: next, totalRounds: 3 });
    expect(handsOf(rebuilt)).toEqual(bySeat(expectedDeal(rebuilt.input, next, 1)));
    expect(handsOf(rebuilt)).not.toEqual(bySeat(expectedDeal(rebuilt.input, next, 0)));
  });

  it("keeps the points of the rounds that were finished and records which attempt each round was dealt with", () => {
    const interrupted = openTable();
    interrupted.table.start();
    const json = checkpointAfter(interrupted, 1, ACTIVE);
    const finished = interrupted.checkpoints[0]!.rounds;

    const rebuilt = restoreTable(json, { dealAttempt: 1 });
    expect(rebuilt.table.publicView().seats.map((seat) => seat.points)).toEqual(finished[0]!.seats.map((seat) => seat.points));
    rebuilt.table.start();
    playWith(rebuilt, ACTIVE, () => rebuilt.table.state() === "complete");
    const result = rebuilt.table.result()!;

    expect(result.rounds[0]).toEqual(finished[0]);
    expect(result.rounds.map((round) => [round.round, round.dealAttempt])).toEqual([[1, 0], [2, 1], [3, 1]]);
    expect(result).not.toEqual(uninterrupted(ACTIVE));
    for (const seat of result.seats) {
      expect(seat.points).toBe(result.rounds.reduce((sum, round) => sum + round.seats[seat.seat].points, 0));
    }
  });

  it("survives a second crash: each rebuild deals with the attempt it is given", () => {
    const first = openTable();
    first.table.start();
    const afterOne = checkpointAfter(first, 1, ACTIVE);
    const second = restoreTable(afterOne, { dealAttempt: 1 });
    second.table.start();
    playWith(second, ACTIVE, () => second.checkpoints.length === 1);
    const afterTwo = JSON.stringify(second.checkpoints[0]);

    const third = restoreTable(afterTwo, { dealAttempt: 2 });
    third.table.start();
    playWith(third, ACTIVE, () => third.table.state() === "complete");

    expect(second.checkpoints[0]!.rounds.map((round) => round.dealAttempt)).toEqual([0, 1]);
    expect(third.table.result()!.rounds.map((round) => round.dealAttempt)).toEqual([0, 1, 2]);
  });

  it("a table that crashed in its first round has no checkpoint: it is opened again with the next deal attempt", () => {
    const again = openTable({ dealAttempt: 1 });

    expect(handsOf(again)).toEqual(bySeat(expectedDeal(again.input, 1, 1)));
    expect(handsOf(again)).not.toEqual(handsOf(openTable()));
  });

  it("keeps every seat's control: an autopilot seat is not waited for again", () => {
    const interrupted = openTable();
    interrupted.table.start();
    const json = checkpointAfter(interrupted, 1, ACTIVE);
    expect(controlsOf(interrupted)).toEqual(["player", "player", "autopilot", "autopilot"]);

    const rebuilt = restoreTable(json, { dealAttempt: 1 });
    expect(controlsOf(rebuilt)).toEqual(["player", "player", "autopilot", "autopilot"]);
    rebuilt.table.start();
    playWith(rebuilt, ACTIVE, () => rebuilt.table.state() === "complete");

    expect(typesOf(rebuilt)).not.toContain("TURN_TIMEOUT");
  });

  it("keeps a timeout a seat had behind it: the next one hands the seat to the autopilot", () => {
    const others = ["ann", "ben", "cid"];
    const danOnLastTile = (world: World): boolean => {
      const turn = turnOf(world);
      return turn !== undefined && userAt(world, turn.seat) === "dan" && world.table.seatView("dan")!.you.hand.length === 1;
    };
    const interrupted = openTable();
    interrupted.table.start();
    // Everybody plays, dan too, until dan lets the clock run out on his last tile of round 1.
    playWith(interrupted, FOUR, () => danOnLastTile(interrupted));
    playWith(interrupted, others, () => interrupted.checkpoints.length === 1);
    const checkpoint = interrupted.checkpoints[0]!;

    const rebuilt = restoreTable(JSON.stringify(checkpoint), { dealAttempt: 1 });
    rebuilt.table.start();
    playWith(rebuilt, others, () => typesOf(rebuilt).includes("TURN_TIMEOUT"));

    expect(checkpoint.seats[3]).toEqual({ kind: "user", seat: 3, userId: "dan", control: { control: "player", timeoutsInARow: 1 } });
    expect(controlsOf(rebuilt)[3]).toBe("autopilot");
  });

  it("everyone is offline at a rebuilt table until the connections say otherwise", () => {
    const interrupted = openTable();
    FOUR.forEach((userId) => interrupted.table.setPresence(userId, "online"));
    interrupted.table.start();
    const json = checkpointAfter(interrupted, 1, ACTIVE);

    const rebuilt = restoreTable(json, { dealAttempt: 1 });

    expect(rebuilt.table.publicView().seats.map((seat) => seat.kind === "user" && seat.presence)).toEqual([
      "offline",
      "offline",
      "offline",
      "offline"
    ]);
    expect(json).not.toContain("presence");
  });

  it("waits to be started, tells nobody about the deal it made, and its turn ids cannot match those of the lost deal", () => {
    const interrupted = openTable({ holdCheckpoints: true });
    interrupted.table.start();
    const json = checkpointAfter(interrupted, 1, ACTIVE);
    interrupted.table.checkpointSaved(1);
    interrupted.clock.advance(PACE.botPaceMs);
    const lost = turnOf(interrupted)!;

    const rebuilt = restoreTable(json, { dealAttempt: 1 });
    expect(rebuilt.updates).toEqual([]);
    expect(rebuilt.clock.pendingTimers()).toBe(0);
    rebuilt.table.start();
    rebuilt.clock.advance(PACE.botPaceMs);
    const fresh = turnOf(rebuilt)!;

    expect(fresh.seat).toBe(lost.seat);
    expect(fresh.turnId).not.toBe(lost.turnId);
    // A second recovery opens the same seat's turn again: the turn id of the first must not fit it.
    const again = restoreTable(json, { dealAttempt: 2 });
    again.table.start();
    again.clock.advance(PACE.botPaceMs);
    expect(turnOf(again)!.seat).toBe(fresh.seat);
    expect(turnOf(again)!.turnId).not.toBe(fresh.turnId);
    const stale = rebuilt.table.command(userAt(rebuilt, fresh.seat)!, { type: "bid", requestId: "old", turnId: lost.turnId, bid: 1 });
    expect(stale).toEqual({ ok: false, reason: "rejected", code: "turn_id_mismatch" });
  });

  it("the cup's seed still decides the deals of a rebuilt table", () => {
    const interrupted = openTable();
    interrupted.table.start();
    const json = checkpointAfter(interrupted, 1, ACTIVE);

    const rebuilt = restoreTable(json, { dealAttempt: 1 });
    const otherSeed = restoreTable(json, { dealAttempt: 1, seed: OTHER_SEED });

    expect(handsOf(otherSeed)).not.toEqual(handsOf(rebuilt));
    expect(handsOf(otherSeed)).toEqual(bySeat(expectedDeal(otherSeed.input, 2, 1)));
  });
});

describe("what a table refuses to be rebuilt from", () => {
  function goodCheckpoint(): CupTableCheckpoint {
    const world = openTable();
    world.table.start();
    return JSON.parse(checkpointAfter(world, 1, ACTIVE)) as CupTableCheckpoint;
  }
  const rebuild = (checkpoint: unknown, options: TableOptions = {}): (() => unknown) => {
    return () => restoreTable(JSON.stringify(checkpoint), { dealAttempt: 1, ...options });
  };
  type Json = Record<string, unknown>;
  /** The object at a dotted path of a checkpoint, to be tampered with. */
  const at = (root: Json, path: string): Json =>
    path.split(".").reduce<Json>((here, key) => here[key] as Json, root);
  const list = (root: Json, path: string): unknown[] => at(root, path) as unknown as unknown[];
  const changed = (change: (checkpoint: Json) => void): Json => {
    const checkpoint = goodCheckpoint() as unknown as Json;
    change(checkpoint);
    return checkpoint;
  };
  const noPoints = { bid: 0, tricksWon: 0, points: 0 };

  it("is rebuilt from a checkpoint of its own", () => {
    expect(rebuild(goodCheckpoint())).not.toThrow();
  });

  it.each<[string, TableOptions]>([
    ["cup", { cupId: "cup-2026-W52" }],
    ["stage", { stage: 1 }],
    ["table", { tableNo: 8 }]
  ])("a checkpoint of another %s", (_what, options) => {
    expect(rebuild(goodCheckpoint(), options)).toThrow("another table");
  });

  it("a checkpoint with other people in its seats", () => {
    expect(rebuild(goodCheckpoint(), { people: ["ann", "ben", "cid", "eve"] })).toThrow("other seats");
    expect(rebuild(goodCheckpoint(), { people: ["ben", "ann", "cid", "dan"] })).toThrow("other seats");
    expect(rebuild(goodCheckpoint(), { people: ["ann", "ben", "cid", null] })).toThrow("other seats");
  });

  it.each<[string, (checkpoint: Json) => void]>([
    ["of another version", (c) => { c.v = 2; }],
    ["without its rounds", (c) => { delete c.rounds; }],
    ["with a field nobody knows", (c) => { c.extra = 1; }],
    ["with a field nobody knows inside the game", (c) => { at(c, "game.coreState").extra = 1; }],
    ["that carries a seed", (c) => { at(c, "game").seed = "x"; }],
    ["that carries a game id", (c) => { at(c, "game").gameId = "cup-2026-W51:0:7"; }],
    ["taken in the middle of a round", (c) => { at(c, "game.coreState").phase = "playing"; }],
    ["with an open turn", (c) => { at(c, "game").currentTurn = { turnId: "t", playerId: "1", startedAt: 0, deadlineAt: 1, allowedActionTypes: [], phase: "playing" }; }],
    ["with a tile in a hand", (c) => { at(c, "game.coreState.players.0").hand = [{ side1: 1, side2: 2 }]; }],
    ["with a tile left on the table", (c) => { at(c, "game.coreState").currentTrick = [at(c, "game.coreState.completedTricks.0.0")]; }],
    ["with three seats", (c) => { list(c, "seats").pop(); }],
    ["with three players in the game", (c) => { list(c, "game.coreState.players").pop(); }],
    ["with a bot under somebody's control", (c) => { list(c, "seats")[3] = { kind: "filler", seat: 3, control: { control: "autopilot" } }; }],
    ["with an autopilot that counts timeouts", (c) => { at(c, "seats.2").control = { control: "autopilot", timeoutsInARow: 1 }; }],
    ["with more timeouts than a player can have", (c) => { at(c, "seats.0").control = { control: "player", timeoutsInARow: 2 }; }],
    ["with a negative timeout count", (c) => { at(c, "seats.0").control = { control: "player", timeoutsInARow: -1 }; }],
    ["with seats out of order", (c) => { list(c, "seats").reverse(); }],
    ["whose rounds are misnumbered", (c) => { at(c, "rounds.0").round = 2; }],
    ["with more rounds than the game has played", (c) => { list(c, "rounds").push({ ...at(c, "rounds.0"), round: 2, seats: [noPoints, noPoints, noPoints, noPoints] }); }],
    ["with no finished round", (c) => { c.rounds = []; }],
    ["with three player rows in the game", (c) => { list(c, "game.players").pop(); }],
    ["of a match that is over", (c) => {
      at(c, "game.coreState").currentRound = 3;
      for (const round of [2, 3]) {
        list(c, "rounds").push({ round, dealAttempt: 0, seats: [noPoints, noPoints, noPoints, noPoints] });
      }
    }],
    ["of a match of three and a half rounds", (c) => { at(c, "game.coreState").totalRounds = 3.5; }],
    ["on another move clock", (c) => { at(c, "game").turnDurationMs = 10_000; }],
    ["whose points do not add up to the game's scores", (c) => { at(c, "rounds.0.seats.1").points = 1 + (at(c, "rounds.0.seats.1").points as number); }],
    ["where a person's seat is a bot in the game", (c) => { at(c, "game.coreState.players.0").isAI = true; }],
    ["with a fractional deal attempt", (c) => { at(c, "rounds.0").dealAttempt = 0.5; }],
    ["with a tile that does not exist", (c) => { at(c, "game.coreState.completedTricks.0.0.tile").side1 = 7; }]
  ])("a checkpoint %s", (_what, change) => {
    expect(rebuild(changed(change))).toThrow("not a valid checkpoint");
  });

  it("a checkpoint with a bot under somebody's control, at a table that has a bot", () => {
    const people = ["ann", "ben", "cid", null];
    const world = openTable({ people });
    world.table.start();
    const checkpoint = JSON.parse(checkpointAfter(world, 1, ACTIVE)) as Json;
    expect(rebuild(checkpoint, { people })).not.toThrow();

    list(checkpoint, "seats")[3] = { kind: "filler", seat: 3, control: { control: "autopilot" } };

    expect(rebuild(checkpoint, { people })).toThrow("not a valid checkpoint");
  });

  it.each([[null], [7], ["text"], [[]], [{}]])("something that is no checkpoint at all: %j", (value) => {
    expect(rebuild(value)).toThrow("not a valid checkpoint");
  });

  it("an input it would not be opened with either", () => {
    expect(rebuild(goodCheckpoint(), { dealAttempt: -1 })).toThrow("deal attempt");
  });

  it("says which field is wrong", () => {
    expect(rebuild(changed((c) => { at(c, "game.coreState.players.2").totalScore = "many"; }))).toThrow(
      /game\.coreState\.players\.2\.totalScore/
    );
  });

  it("tiles that were played are still in a valid checkpoint: all 28 of the round", () => {
    const checkpoint = goodCheckpoint();

    expect(new Set(tilesIn(checkpoint.game.coreState.completedTricks)).size).toBe(28);
  });
});
