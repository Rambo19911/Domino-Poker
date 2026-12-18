import { describe, expect, it } from "vitest";

import {
  act,
  MOVE_CLOCK,
  openTable,
  PACE,
  playWith,
  turnOf,
  userAt,
  type TableOptions,
  type World
} from "./tableWorld.js";

/**
 * There is no stage time limit, so a table that stops moving hangs the whole
 * cup. Whatever the table's listener throws, play must go on as if it had returned.
 */

type GameEvent = World["updates"][number]["events"][number]["event"];

const eventsOf = (world: World): GameEvent[] => world.updates.flatMap((update) => update.events.map((entry) => entry.event));

/** Two people play, two are left to the clock: commands, timeouts, the autopilot and both round boundaries all happen. */
const PLAYING = ["ann", "ben"];

function playedOut(options: TableOptions = {}): World {
  const world = openTable(options);
  world.table.start();
  playWith(world, PLAYING, () => world.table.state() === "complete");
  return world;
}

describe("a listener that throws does not park the table", () => {
  const undisturbed = playedOut();

  it("on every update: the match is the undisturbed one, event for event and to the millisecond", () => {
    const world = playedOut({ listenerThrows: (during) => during === "update" });

    expect(world.table.result()).toEqual(undisturbed.table.result());
    expect(eventsOf(world)).toEqual(eventsOf(undisturbed));
    expect(world.clock.now()).toBe(undisturbed.clock.now());
    expect(world.results).toEqual(undisturbed.results);
  });

  it.each([1, 2, 3, 40, 150])("on update %i only: the match is the undisturbed one", (failing) => {
    const world = playedOut({ listenerThrows: (during, nth) => during === "update" && nth === failing });

    expect(world.table.result()).toEqual(undisturbed.table.result());
    expect(eventsOf(world)).toEqual(eventsOf(undisturbed));
    expect(world.clock.now()).toBe(undisturbed.clock.now());
    expect(world.listenerErrors).toHaveLength(1);
  });

  it("in onResult: the table is complete and holds its result", () => {
    const world = playedOut({ listenerThrows: (during) => during === "result" });

    expect(world.table.state()).toBe("complete");
    expect(world.table.result()).toEqual(undisturbed.table.result());
    expect(world.results).toHaveLength(1);
    expect(world.clock.pendingTimers()).toBe(0);
  });

  it("in everything at once, with checkpoints acknowledged by the caller: still the undisturbed match", () => {
    const world = openTable({ listenerThrows: () => true });
    world.table.start();
    playWith(world, PLAYING, () => {
      world.table.checkpointSaved(world.checkpoints.length);
      return world.table.state() === "complete";
    });

    expect(world.table.result()).toEqual(undisturbed.table.result());
    expect(eventsOf(world)).toEqual(eventsOf(undisturbed));
  });

  it("an accepted move is answered { ok: true } and play passes on", () => {
    const world = openTable({ listenerThrows: (during) => during === "update" });
    world.table.start();
    world.clock.advance(PACE.botPaceMs);
    const turn = turnOf(world)!;
    const userId = userAt(world, turn.seat)!;

    const outcome = world.table.command(userId, { type: "bid", requestId: "r1", turnId: turn.turnId, bid: 2 });

    expect(outcome).toEqual({ ok: true });
    expect(world.table.publicView().seats[turn.seat]!.bid).toBe(2);
    world.clock.advance(PACE.botPaceMs);
    expect(turnOf(world)?.seat).toBe((turn.seat + 1) % 4);
  });

  it("a timeout still makes the move and passes play on", () => {
    const world = openTable({ listenerThrows: (during) => during === "update" });
    world.table.start();
    world.clock.advance(PACE.botPaceMs);
    const turn = turnOf(world)!;

    world.clock.advance(MOVE_CLOCK + 1);
    world.clock.advance(PACE.botPaceMs);

    expect(world.table.publicView().seats[turn.seat]!.bid).toBe(0);
    expect(turnOf(world)?.seat).toBe((turn.seat + 1) % 4);
  });

  it("a resume and a presence change are answered { ok: true } and are made", () => {
    const world = openTable({ listenerThrows: (during) => during === "update" });
    world.table.start();
    playWith(world, ["ann", "ben", "dan"], () => world.table.publicView().seats[2]!.kind === "user" && controlOf(world, 2) === "autopilot");

    expect(world.table.resumeControl("cid")).toEqual({ ok: true });
    expect(world.table.setPresence("cid", "online")).toEqual({ ok: true });

    expect(world.table.publicView().seats[2]).toMatchObject({ control: "player", presence: "online" });
  });

  function controlOf(world: World, seat: number): string | undefined {
    const at = world.table.publicView().seats[seat]!;
    return at.kind === "user" ? at.control : undefined;
  }
});

describe("a checkpoint the listener threw on was not saved", () => {
  it("the table waits for checkpointSaved and deals nothing meanwhile", () => {
    const world = openTable({ listenerThrows: (during) => during === "checkpoint" });
    world.table.start();
    playWith(world, PLAYING, () => world.checkpoints.length === 1);
    const updates = world.updates.length;

    world.clock.advance(20 * MOVE_CLOCK);

    expect(world.table.state()).toBe("running");
    expect(world.table.publicView().game).toMatchObject({ phase: "roundEnd", currentRound: 1 });
    expect(world.updates).toHaveLength(updates);
    expect(world.clock.pendingTimers()).toBe(0);
    expect(world.listenerErrors.map((entry) => entry.during)).toEqual(["checkpoint"]);
  });

  it("once the caller does save it, the match goes on and ends as the undisturbed one", () => {
    const undisturbed = playedOut();
    const world = openTable({ listenerThrows: (during) => during === "checkpoint" });
    world.table.start();

    for (const rounds of [1, 2]) {
      playWith(world, PLAYING, () => world.checkpoints.length === rounds);
      world.table.checkpointSaved(rounds);
    }
    playWith(world, PLAYING, () => world.table.state() === "complete");

    expect(world.table.result()).toEqual(undisturbed.table.result());
    expect(eventsOf(world)).toEqual(eventsOf(undisturbed));
  });
});

describe("the failure is not swallowed silently", () => {
  it("every failure is handed to onListenerError with the call it happened in", () => {
    const world = openTable({ listenerThrows: () => true });
    world.table.start();
    playWith(world, PLAYING, () => {
      world.table.checkpointSaved(world.checkpoints.length);
      return world.table.state() === "complete";
    });

    const during = world.listenerErrors.map((entry) => entry.during);
    expect(during.filter((call) => call === "update")).toHaveLength(world.updates.length);
    expect(during.filter((call) => call === "checkpoint")).toHaveLength(2);
    expect(during.filter((call) => call === "result")).toHaveLength(1);
    expect(during.at(-1)).toBe("result");
    expect(world.listenerErrors[0]!.error).toEqual(new Error("The listener failed during update 1."));
  });

  it("a listener that never throws reports nothing", () => {
    expect(playedOut().listenerErrors).toEqual([]);
  });

  it("with no onListenerError the error is dropped and the match is still the undisturbed one", () => {
    const undisturbed = playedOut();
    const world = playedOut({ listenerThrows: (during) => during !== "checkpoint", errorHandler: "none" });

    expect(world.table.result()).toEqual(undisturbed.table.result());
    expect(eventsOf(world)).toEqual(eventsOf(undisturbed));
  });

  it("an onListenerError that throws itself does not park the table either", () => {
    const undisturbed = playedOut();
    const world = playedOut({ listenerThrows: (during) => during !== "checkpoint", errorHandler: "throws" });

    expect(world.table.result()).toEqual(undisturbed.table.result());
    expect(world.listenerErrors.length).toBeGreaterThan(100);
  });

  it("the act of a person at a table with a broken listener is still theirs to make", () => {
    const world = openTable({ listenerThrows: (during) => during === "update", errorHandler: "none" });
    world.table.start();
    world.clock.advance(PACE.botPaceMs);

    expect(act(world, userAt(world, turnOf(world)!.seat)!)).toBe(true);
  });
});
