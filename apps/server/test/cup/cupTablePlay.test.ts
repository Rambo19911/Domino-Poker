import { makeAIBid } from "@domino-poker/core";
import { cup } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import {
  act,
  expectedDeal,
  FOUR,
  MOVE_CLOCK,
  openTable,
  PACE,
  playOut,
  playWith,
  SEED,
  TIMED_OUT,
  turnOf,
  userAt,
  type World
} from "./tableWorld.js";

type GameEvent = World["updates"][number]["events"][number]["event"];

const eventsOf = (world: World): GameEvent[] => world.updates.flatMap((update) => update.events.map((entry) => entry.event));
const typesOf = (world: World, from = 0): string[] =>
  world.updates.slice(from).flatMap((update) => update.events.map((entry) => entry.event.type));

/** Opens a table, starts it and runs to the first open turn. */
function started(options: Parameters<typeof openTable>[0] = {}): World {
  const world = openTable(options);
  world.table.start();
  world.clock.advance(PACE.botPaceMs);
  return world;
}

describe("a cup table plays its match to the end", () => {
  it("starting it opens the first turn after one bot pace, for the seat after the dealer", () => {
    const world = openTable();

    world.table.start();
    expect(world.table.state()).toBe("running");
    expect(turnOf(world)).toBeUndefined();
    world.clock.advance(PACE.botPaceMs - 1);
    expect(turnOf(world)).toBeUndefined();
    world.clock.advance(1);

    const { game } = world.table.publicView();
    expect(turnOf(world)?.seat).toBe((game.dealerIndex + 1) % 4);
    expect(typesOf(world)).toEqual(["TURN_STARTED"]);
  });

  it("starting it twice changes nothing", () => {
    const world = started();
    const before = JSON.stringify(world.table.publicView());

    world.table.start();
    world.clock.advance(PACE.botPaceMs);

    expect(JSON.stringify(world.table.publicView())).toBe(before);
    expect(world.updates).toHaveLength(1);
  });

  it("with nobody ever acting, four people's seats still play all three rounds and give a result", () => {
    const world = openTable();
    world.table.start();

    const result = playOut(world);

    expect(world.table.state()).toBe("complete");
    expect(result.rounds.map((round) => round.round)).toEqual([1, 2, 3]);
    expect(world.table.publicView().seats.map((seat) => (seat.kind === "user" ? seat.control : "bot"))).toEqual([
      "autopilot",
      "autopilot",
      "autopilot",
      "autopilot"
    ]);
    expect(world.table.publicView().game.phase).toBe("gameEnd");
    expect(world.results).toEqual([result]);
    expect(world.clock.pendingTimers()).toBe(0);
  });

  it("the same seed gives the same match, event for event, and the same result", () => {
    const first = openTable();
    const second = openTable();
    first.table.start();
    second.table.start();

    const a = playOut(first);
    const b = playOut(second);

    expect(b).toEqual(a);
    expect(eventsOf(second)).toEqual(eventsOf(first));
    expect(second.clock.now()).toBe(first.clock.now());
  });

  it("the result is what rankTable takes, and its places are rankTable's", () => {
    const world = openTable({ people: ["ann", "ben", "cid", null] });
    world.table.start();

    const result = playOut(world);

    expect(result).toMatchObject({ cupId: "cup-2026-W51", stage: 0, tableNo: 7 });
    expect(result.seats.map((seat) => (seat.kind === "user" ? seat.userId : "bot"))).toEqual(["ann", "ben", "cid", "bot"]);
    for (const seat of result.seats) {
      const rounds = result.rounds.map((round) => round.seats[seat.seat]);
      expect(seat.points).toBe(rounds.reduce((sum, round) => sum + round.points, 0));
      expect(seat.exactBids).toBe(rounds.filter((round) => round.bid === round.tricksWon).length);
      expect(seat.lastRoundPoints).toBe(rounds[2]!.points);
      if (seat.kind === "user") {
        expect(seat.tieKey).toBe(cup.tieKey(SEED, 0, 7, seat.userId));
      }
    }
    expect(result.ranking).toEqual(cup.rankTable(result.seats));
    expect(result.ranking.filter((seat) => seat.kind === "user").map((seat) => seat.kind === "user" && seat.place)).toEqual([1, 2, 3]);
    expect(world.table.publicView().seats.map((seat) => seat.points)).toEqual(result.seats.map((seat) => seat.points));
  });

  it("every round takes seven tricks from every seat's four bids and 28 tiles", () => {
    const world = openTable();
    world.table.start();

    const result = playOut(world);

    for (const round of result.rounds) {
      expect(round.seats.reduce((sum, seat) => sum + seat.tricksWon, 0)).toBe(7);
      expect(round.dealAttempt).toBe(0);
    }
    const events = eventsOf(world);
    expect(events.filter((event) => event.type === "BID_ACCEPTED")).toHaveLength(12);
    expect(events.filter((event) => event.type === "MOVE_ACCEPTED")).toHaveLength(84);
    expect(events.filter((event) => event.type === "ROUND_RESULT")).toHaveLength(3);
    expect(events.at(-1)?.type).toBe("GAME_OVER");
  });

  it("a finished table ignores the clock, commands and being started again", () => {
    const world = openTable();
    world.table.start();
    const result = playOut(world);
    const updates = world.updates.length;

    world.table.start();
    world.clock.advance(10 * MOVE_CLOCK);
    const refused = world.table.command("ann", { type: "bid", requestId: "late", turnId: "x", bid: 1 });

    expect(refused).toEqual({ ok: false, reason: "rejected", code: "turn_not_started" });
    expect(world.table.state()).toBe("complete");
    expect(world.table.result()).toEqual(result);
    expect(world.updates).toHaveLength(updates);
    expect(world.results).toHaveLength(1);
  });

  it("has no result until the match is over", () => {
    const world = started();

    expect(world.table.result()).toBeUndefined();
    expect(world.results).toEqual([]);
  });

  it("a disposed table stops: no timer is left and time changes nothing", () => {
    const world = started();
    const before = JSON.stringify(world.table.publicView());

    world.table.dispose();

    expect(world.clock.pendingTimers()).toBe(0);
    world.clock.advance(5 * MOVE_CLOCK);
    expect(JSON.stringify(world.table.publicView())).toBe(before);
  });
});

describe("a disposed table stays stopped", () => {
  const sightOf = (world: World): string =>
    JSON.stringify([world.table.state(), world.table.publicView(), world.updates.length, world.clock.pendingTimers()]);

  it("a checkpoint write that ends after it was disposed deals nothing", () => {
    const world = openTable({ holdCheckpoints: true });
    world.table.start();
    world.clock.runUntil(() => world.checkpoints.length === 1);
    world.table.dispose();
    const before = sightOf(world);

    world.table.checkpointSaved(1);
    world.clock.advance(10 * MOVE_CLOCK);

    expect(sightOf(world)).toBe(before);
    expect(world.table.publicView().game).toMatchObject({ phase: "roundEnd", currentRound: 1 });
  });

  it("a command, a resume and a presence change are refused and change nothing, even in the open turn", () => {
    const world = started();
    const turn = turnOf(world)!;
    const userId = userAt(world, turn.seat)!;
    world.table.dispose();
    const before = sightOf(world);

    expect(world.table.command(userId, { type: "bid", requestId: "r1", turnId: turn.turnId, bid: 1 })).toEqual({
      ok: false,
      reason: "stopped"
    });
    expect(world.table.resumeControl(userId)).toEqual({ ok: false, reason: "stopped" });
    expect(world.table.setPresence(userId, "online")).toEqual({ ok: false, reason: "stopped" });
    world.clock.advance(10 * MOVE_CLOCK);

    expect(sightOf(world)).toBe(before);
  });

  it("it cannot be started, before or after", () => {
    const never = openTable();
    never.table.dispose();
    never.table.dispose();
    never.table.start();
    never.clock.advance(MOVE_CLOCK);

    expect(never.table.state()).toBe("seated");
    expect(never.updates).toEqual([]);
    expect(never.clock.pendingTimers()).toBe(0);
  });

  it("disposed of between two moves of the server, the next move is never made", () => {
    const world = openTable();
    world.table.start();

    world.table.dispose();
    world.clock.advance(MOVE_CLOCK);

    expect(world.clock.pendingTimers()).toBe(0);
    expect(world.updates).toEqual([]);
    expect(turnOf(world)).toBeUndefined();
  });

  it("says the state it was stopped in, and still shows the table", () => {
    const world = started();

    world.table.dispose();
    world.table.dispose();

    expect(world.table.state()).toBe("running");
    expect(world.table.result()).toBeUndefined();
    expect(world.table.seatView("ann")!.you.hand).toHaveLength(7);
  });

  it("disposing a finished table changes nothing: its result stays", () => {
    const world = openTable();
    world.table.start();
    const result = playOut(world);

    world.table.dispose();

    expect(world.table.state()).toBe("complete");
    expect(world.table.result()).toEqual(result);
    expect(world.table.setPresence("ann", "online")).toEqual({ ok: true });
  });
});

describe("the move clock", () => {
  it("gives a seat under its player's control 30 seconds and not a millisecond less", () => {
    const world = started();
    const turn = turnOf(world)!;

    world.clock.advance(MOVE_CLOCK);

    expect(turnOf(world)).toEqual(turn);
    expect(typesOf(world)).toEqual(["TURN_STARTED"]);
  });

  it("while a person is waited for nothing else is scheduled: the move clock is the only timer", () => {
    const world = started();

    expect(world.clock.pendingTimers()).toBe(1);
    expect(world.clock.nextFireAt()).toBe(world.table.publicView().game.deadlineAt! + 1);
  });

  it("when it runs out in the bidding the server bids 0 for the seat, as an MP turn timer does", () => {
    const world = started();
    const seat = turnOf(world)!.seat;

    world.clock.advance(TIMED_OUT);

    expect(typesOf(world, 1)).toEqual(["TURN_TIMEOUT", "BID_ACCEPTED"]);
    expect(eventsOf(world).at(-1)).toMatchObject({ type: "BID_ACCEPTED", bid: 0 });
    expect(world.table.publicView().seats[seat]!.bid).toBe(0);
  });

  it("then play passes on: the next seat's turn opens one bot pace later, with a full clock", () => {
    const world = started();
    const first = turnOf(world)!;
    world.clock.advance(TIMED_OUT);
    expect(turnOf(world)).toBeUndefined();

    world.clock.advance(PACE.botPaceMs);

    const next = turnOf(world)!;
    expect(next.seat).toBe((first.seat + 1) % 4);
    expect(next.turnId).not.toBe(first.turnId);
    expect(world.table.publicView().game.deadlineAt).toBe(world.clock.now() + MOVE_CLOCK);
  });

  it("when it runs out in the play the server plays a tile of the seat's hand and the turn passes", () => {
    const world = started();
    playWith(world, FOUR, () => world.table.publicView().game.phase === "playing" && turnOf(world) !== undefined);
    const turn = turnOf(world)!;
    const userId = userAt(world, turn.seat)!;
    const hand = world.table.seatView(userId)!.you.hand;
    const from = world.updates.length;

    world.clock.advance(TIMED_OUT);

    expect(typesOf(world, from)).toEqual(["TURN_TIMEOUT", "MOVE_ACCEPTED"]);
    const move = eventsOf(world).at(-1) as Extract<GameEvent, { type: "MOVE_ACCEPTED" }>;
    expect(hand).toContainEqual(move.tile);
    expect(world.table.seatView(userId)!.you.hand).toHaveLength(6);
    world.clock.advance(PACE.botPaceMs);
    expect(turnOf(world)?.seat).toBe((turn.seat + 1) % 4);
  });

  it("a move made in time stops the clock: nothing happens when the 30 seconds would have ended", () => {
    const world = started();
    const first = userAt(world, turnOf(world)!.seat)!;
    world.clock.advance(MOVE_CLOCK - 5_000);

    expect(act(world, first)).toBe(true);
    world.clock.advance(PACE.botPaceMs);
    const second = turnOf(world)!;
    world.clock.advance(5_000);

    expect(turnOf(world)).toEqual(second);
    expect(eventsOf(world).some((event) => event.type === "TURN_TIMEOUT")).toBe(false);
  });

  it("a move sent after the 30 seconds is refused", () => {
    const world = started();
    const turn = turnOf(world)!;
    const userId = userAt(world, turn.seat)!;
    world.clock.advance(MOVE_CLOCK);
    expect(world.table.command(userId, { type: "bid", requestId: "on-time", turnId: turn.turnId, bid: 2 }).ok).toBe(true);

    const late = started();
    const lateTurn = turnOf(late)!;
    late.clock.advance(TIMED_OUT);

    expect(
      late.table.command(userAt(late, lateTurn.seat)!, { type: "bid", requestId: "late", turnId: lateTurn.turnId, bid: 2 })
    ).toEqual({ ok: false, reason: "rejected", code: "turn_not_started" });
  });
});

describe("a bot's seat in the heats", () => {
  const withBot = { people: ["ann", "ben", "cid", null] } as const;

  it("is played by the MP bot: it bids what the bot bids for its hand", () => {
    const world = openTable(withBot);
    const botHand = expectedDeal(world.input, 1).slice(21, 28);
    world.table.start();

    playWith(world, FOUR, () => world.table.publicView().seats[3]!.bid >= 0);

    expect(world.table.publicView().seats[3]!.bid).toBe(makeAIBid({ id: "4", name: "bot", isAI: true, playerType: "cpu", hand: botHand, bid: -1, tricksWon: 0, totalScore: 0 }));
  });

  it("moves at bot tempo: a short think after its turn opens, never the move clock", () => {
    const world = openTable(withBot);
    world.table.start();
    playWith(world, FOUR, () => turnOf(world)?.seat === 3);
    const opened = world.clock.now();
    const from = world.updates.length;
    expect(world.table.publicView().game).not.toHaveProperty("deadlineAt");
    expect(JSON.stringify(world.table.seatView("ann"))).not.toContain("deadlineAt");

    world.clock.advance(PACE.botPaceMs * 0.4 - 1);
    expect(typesOf(world, from)).toEqual([]);
    world.clock.advance(1);

    expect(typesOf(world, from)).toEqual(["BID_ACCEPTED"]);
    expect(world.clock.now() - opened).toBe(320);
  });

  it("holds its seat to the end and is ranked without a place", () => {
    const world = openTable(withBot);
    world.table.start();

    const result = playOut(world);

    expect(world.table.publicView().seats[3]).toMatchObject({ kind: "filler", seat: 3 });
    expect(result.seats[3]).toMatchObject({ kind: "filler", seat: 3 });
    expect(result.ranking.find((seat) => seat.kind === "filler")).not.toHaveProperty("place");
  });

});

describe("the tempo of moves the server makes", () => {
  const tricksDone = (world: World): number => eventsOf(world).filter((event) => event.type === "TRICK_COMPLETED").length;

  it("a trick the server finished stays on the table for the trick pause before the next turn opens", () => {
    const world = openTable();
    world.table.start();
    // Nobody acts: by the end of the first trick all four seats are on autopilot,
    // so the second trick is played and finished by the server alone.
    world.clock.runUntil(() => tricksDone(world) === 2);
    const from = world.updates.length;

    world.clock.advance(PACE.trickPauseMs - 1);
    expect(typesOf(world, from)).toEqual([]);
    world.clock.advance(1);

    expect(typesOf(world, from)).toEqual(["TURN_STARTED"]);
  });

  it("after a person's move the next turn opens one bot pace later", () => {
    const world = started();
    act(world, userAt(world, turnOf(world)!.seat)!);
    const from = world.updates.length;

    world.clock.advance(PACE.botPaceMs - 1);
    expect(typesOf(world, from)).toEqual([]);
    world.clock.advance(1);

    expect(typesOf(world, from)).toEqual(["TURN_STARTED"]);
  });
});
