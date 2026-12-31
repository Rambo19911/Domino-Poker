import { makeAIBid } from "@domino-poker/core";
import { cup } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { FakeClock } from "./fakeClock.js";
import { publicKeyOf } from "./keys.js";
import {
  act,
  DEAL_PAUSE,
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

/** Opens a table that starts as it is opened, and runs to its first open turn. */
function started(options: Parameters<typeof openTable>[0] = {}): World {
  const world = openTable(options);
  world.clock.advance(DEAL_PAUSE);
  return world;
}

describe("a cup table plays its match to the end", () => {
  it("its first turn is for the seat after the dealer, and is the first thing it tells", () => {
    const world = openTable();

    expect(world.table.state()).toBe("running");
    expect(turnOf(world)).toBeUndefined();
    world.clock.advance(DEAL_PAUSE);

    const { game } = world.table.publicView();
    expect(turnOf(world)?.seat).toBe((game.dealerIndex + 1) % 4);
    expect(typesOf(world)).toEqual(["TURN_STARTED"]);
  });

  it("with nobody ever acting, four people's seats still play all three rounds and give a result", () => {
    const world = openTable();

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

    const a = playOut(first);
    const b = playOut(second);

    expect(b).toEqual(a);
    expect(eventsOf(second)).toEqual(eventsOf(first));
    expect(second.clock.now()).toBe(first.clock.now());
  });

  it("the result is what rankTable takes, and its places are rankTable's", () => {
    const world = openTable({ people: ["ann", "ben", "cid", null] });

    const result = playOut(world);

    expect(result).toMatchObject({ cupId: "cup-2026-W51", stage: 0, tableNo: 7 });
    expect(result.seats.map((seat) => (seat.kind === "user" ? seat.userId : "bot"))).toEqual(["ann", "ben", "cid", "bot"]);
    for (const seat of result.seats) {
      const rounds = result.rounds.map((round) => round.seats[seat.seat]);
      expect(seat.points).toBe(rounds.reduce((sum, round) => sum + round.points, 0));
      expect(seat.exactBids).toBe(rounds.filter((round) => round.bid === round.tricksWon).length);
      expect(seat.lastRoundPoints).toBe(rounds[2]!.points);
      if (seat.kind === "user") {
        expect(seat.tieKey).toBe(cup.tieKey(SEED, 0, 7, publicKeyOf(seat.userId)));
      }
    }
    expect(result.ranking).toEqual(cup.rankTable(result.seats));
    expect(result.ranking.filter((seat) => seat.kind === "user").map((seat) => seat.kind === "user" && seat.place)).toEqual([1, 2, 3]);
    expect(world.table.publicView().seats.map((seat) => seat.points)).toEqual(result.seats.map((seat) => seat.points));
  });

  it("every round takes seven tricks from every seat's four bids and 28 tiles", () => {
    const world = openTable();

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
    const result = playOut(world);
    const updates = world.updates.length;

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

  it("disposed of between two moves of the server, the next move is never made", () => {
    const world = openTable();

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

    playWith(world, FOUR, () => world.table.publicView().seats[3]!.bid >= 0);

    expect(world.table.publicView().seats[3]!.bid).toBe(makeAIBid({ id: "4", name: "bot", isAI: true, playerType: "cpu", hand: botHand, bid: -1, tricksWon: 0, totalScore: 0 }));
  });

  it("moves at bot tempo: a short think after its turn opens, never the move clock", () => {
    const world = openTable(withBot);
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

describe("how long the table rests after what a seat did", () => {
  /** What a seat did: who made the move, whether it ended a trick, and how long it was until the table's next step. */
  interface Deed {
    readonly by: "person" | "clock" | "bot";
    readonly what: "bid" | "tile" | "last tile";
    readonly rest: number;
    readonly shows: cup.TableMoment["kind"];
  }

  /** A table that writes down every step it tells. */
  function watched(people: readonly (string | null)[]): { readonly world: World; readonly deeds: () => readonly Deed[] } {
    const clock = new FakeClock();
    const steps: { readonly at: number; readonly events: readonly GameEvent[]; readonly shows: Deed["shows"] }[] = [];
    const world = openTable({
      clock,
      people,
      atUpdate: (table, { events }) => steps.push({ at: clock.now(), events: events.map(({ event }) => event), shows: table.publicView().moment.kind })
    });
    const deeds = (): readonly Deed[] =>
      steps.slice(0, -1).flatMap(({ at, events }, nth): readonly Deed[] => {
        const deed = events.find((event) => event.type === "BID_ACCEPTED" || event.type === "MOVE_ACCEPTED");
        if (deed === undefined) return [];
        const types = events.map(({ type }) => type);
        const next = steps[nth + 1]!;
        return [
          {
            by: types.includes("TURN_TIMEOUT") ? "clock" : people[Number(deed.playerId) - 1] === null ? "bot" : "person",
            what: deed.type === "BID_ACCEPTED" ? "bid" : types.includes("TRICK_COMPLETED") ? "last tile" : "tile",
            rest: next.at - at,
            shows: next.shows
          }
        ];
      });
    return { world, deeds };
  }

  /** Two people who move at once, one the clock moves for in every turn (a paused table hands nobody to the autopilot), and a bot. */
  function ofEveryKind(): readonly Deed[] {
    const { world, deeds } = watched(["ann", "ben", "cid", null]);
    world.table.pause(true);
    playWith(world, ["ann", "ben"], () => world.table.state() === "complete");
    return deeds();
  }

  const different = <T>(values: readonly T[]): readonly T[] => [...new Set(values)].sort();

  it("a finished trick stays as long whoever laid its last tile: a person, the clock for them, or a bot", () => {
    const deeds = ofEveryKind();

    const rests = (by: Deed["by"]) => different(deeds.filter((deed) => deed.by === by && deed.what === "last tile").map(({ rest }) => rest));
    expect({ person: rests("person"), clock: rests("clock"), bot: rests("bot") }).toEqual({
      person: [PACE.trickPauseMs],
      clock: [PACE.trickPauseMs],
      bot: [PACE.trickPauseMs]
    });
  });

  it("at a table of four people so do the last tricks of a round and of the match", () => {
    const { world, deeds } = watched(FOUR);
    playWith(world, FOUR, () => world.table.state() === "complete");

    const lastTiles = deeds().filter(({ what }) => what === "last tile");
    expect(lastTiles).toHaveLength(3 * 7);
    expect(different(lastTiles.map(({ shows }) => shows))).toEqual(["over", "play", "round_result"]);
    expect(different(lastTiles.map(({ rest }) => rest))).toEqual([PACE.trickPauseMs]);
  });

  it("a bid, and a tile that ends no trick, get no longer a rest than before", () => {
    const others = ofEveryKind().filter(({ what }) => what !== "last tile");

    expect(different(others.map(({ by, what }) => `${by}: ${what}`))).toEqual(["bot: bid", "bot: tile", "clock: bid", "clock: tile", "person: bid", "person: tile"]);
    expect(different(others.map(({ rest }) => rest))).toEqual([PACE.botPaceMs]);
  });

  /** A table of four people where `userId` has just laid the last tile of a trick, and the request it was laid with. */
  function trickJustEnded(): { readonly world: World; readonly userId: string; readonly again: () => unknown; readonly endedAt: number } {
    const { world } = watched(FOUR);
    playWith(world, FOUR, () => world.table.publicView().game.currentTrick.length === 3 && turnOf(world) !== undefined);
    const { seat, turnId } = turnOf(world)!;
    const userId = userAt(world, seat)!;
    for (const [nth, tile] of world.table.seatView(userId)!.you.hand.entries()) {
      const again = () => world.table.command(userId, { type: "move", requestId: `last-${nth}`, turnId, tile });
      if (again().ok) return { world, userId, again, endedAt: world.clock.now() };
    }
    throw new Error(`${userId} holds no tile the table accepts.`);
  }

  it("nothing said in the middle of the rest begins it anew: the same request once more, a seat that is taken back, a connection that comes", () => {
    const { world, userId, again, endedAt } = trickJustEnded();

    world.clock.advance(1_000);
    expect(again()).toEqual({ ok: true });
    world.table.resumeControl(userId);
    world.table.setPresence(userId, "online");
    world.clock.runUntil(() => turnOf(world) !== undefined);

    expect(world.clock.now() - endedAt).toBe(PACE.trickPauseMs);
  });

  it("the table says when its rest ends, and a rest whose timer was lost ends once", () => {
    const { world, endedAt } = trickJustEnded();
    expect(world.table.waitingFor()).toEqual({ kind: "server_move", at: endedAt + PACE.trickPauseMs });

    world.clock.loseTimers();
    world.table.nudge();

    const turn = turnOf(world);
    expect(turn).toBeDefined();
    expect(world.clock.pendingTimers()).toBe(1);
    world.clock.advance(MOVE_CLOCK);
    expect(turnOf(world)).toEqual(turn);
  });
});
