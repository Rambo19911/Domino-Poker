import { cup } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { FakeClock } from "./fakeClock.js";
import { NetWorld } from "./netWorld.js";
import {
  DEAL_PAUSE,
  MOVE_CLOCK,
  openTable,
  playOut,
  playWith,
  restoreTable,
  ROUND_PAUSE,
  TIMED_OUT,
  turnOf,
  userAt,
  type World
} from "./tableWorld.js";

/**
 * What a table tells after a restart and while the server cannot save, and what
 * it says it waits for, so that a table whose timer was lost can be moved on.
 */

const COUNTDOWN = 60_000;
const noticesOf = (world: World): unknown => {
  const { recovered, paused } = world.table.publicView();
  return { recovered, paused };
};
const controlOf = (world: World, seat: number): string | undefined => {
  const userId = userAt(world, seat);
  const at = userId === undefined ? undefined : world.table.seatView(userId)?.seats[seat];
  return at?.kind === "user" ? at.control : undefined;
};

function afterRoundOne(): string {
  const first = openTable({ holdCheckpoints: true });
  playWith(first, [], () => first.checkpoints.length === 1);
  return JSON.stringify(first.checkpoints[0]);
}

describe("a table rebuilt after a restart says which round it dealt anew", () => {
  it("rebuilt from the checkpoint of round 1: round 2 was dealt anew, to every seat and every watcher, to the end of the match", () => {
    const world = restoreTable(afterRoundOne(), { dealAttempt: 2 });

    expect(noticesOf(world)).toEqual({ recovered: { round: 2 }, paused: undefined });
    expect(world.table.seatView("ann")?.recovered).toEqual({ round: 2 });
    playOut(world);
    expect(world.table.publicView()).toMatchObject({ moment: { kind: "over" }, recovered: { round: 2 } });
  });

  it("opened before, and its play had begun: round 1 was dealt anew", () => {
    const world = openTable({ dealAttempt: 2, startsIn: -30_000 }, true);
    expect(noticesOf(world)).toEqual({ recovered: { round: 1 }, paused: undefined });
  });

  it("opened before, but counting down again: nothing was dealt, so nothing is told", () => {
    const world = openTable({ dealAttempt: 2, startsIn: COUNTDOWN }, true);
    expect(noticesOf(world)).toEqual({ recovered: undefined, paused: undefined });
    world.clock.advance(COUNTDOWN);
    expect(world.table.publicView()).toMatchObject({ moment: { kind: "dealing" } });
    expect(noticesOf(world)).toEqual({ recovered: undefined, paused: undefined });
  });

  it("opened for the first time, late: nothing is told", () => {
    const world = openTable({ dealAttempt: 1, startsIn: -30_000 });
    expect(noticesOf(world)).toEqual({ recovered: undefined, paused: undefined });
  });
});

describe("a table while the server cannot save: paused", () => {
  it("says so to everyone at once, and stops saying it when the server can again", () => {
    const world = openTable();
    const before = world.updates.length;

    world.table.pause(true);
    expect(noticesOf(world)).toEqual({ recovered: undefined, paused: true });
    expect(world.table.seatView("ben")?.paused).toBe(true);
    expect(world.updates.length).toBe(before + 1);
    world.table.pause(true);
    expect(world.updates.length).toBe(before + 1);

    world.table.pause(false);
    expect(noticesOf(world)).toEqual({ recovered: undefined, paused: undefined });
    expect(world.updates.length).toBe(before + 2);
  });

  it("a move clock that runs out meanwhile still moves for the seat, but never hands it to the autopilot", () => {
    const world = openTable({ people: ["ann", null, null, null] });
    const timeOut = (times: number): void => {
      for (let timeouts = 0; timeouts < times; timeouts += 1) {
        world.clock.runUntil(() => turnOf(world)?.seat === 0);
        const turn = turnOf(world);
        world.clock.advance(TIMED_OUT);
        expect(turnOf(world)).not.toEqual(turn);
      }
    };
    world.table.pause(true);
    timeOut(2 * cup.CUP_CONFIG.timeoutsToAutopilot);
    expect(controlOf(world, 0)).toBe("player");

    // Only the timeouts after the pause count.
    world.table.pause(false);
    timeOut(cup.CUP_CONFIG.timeoutsToAutopilot - 1);
    expect(controlOf(world, 0)).toBe("player");
    timeOut(1);
    expect(controlOf(world, 0)).toBe("autopilot");
  });

  it("a table that is over is not paused", () => {
    const world = openTable();
    playOut(world);
    const before = world.updates.length;
    world.table.pause(true);
    expect(noticesOf(world)).toEqual({ recovered: undefined, paused: undefined });
    expect(world.updates.length).toBe(before);
  });
});

describe("what a table waits for, and a table whose timer was lost", () => {
  it("counting down, it waits for its start; lost, a nudge starts it", () => {
    const world = openTable({ startsIn: COUNTDOWN });
    expect(world.table.waitingFor()).toEqual({ kind: "start", at: world.input.startsAt });

    world.clock.loseTimers();
    world.clock.advance(COUNTDOWN + cup.STALL_MARGIN_MS + 1);
    expect(world.table.publicView().moment.kind).toBe("countdown");
    world.table.nudge();
    expect(world.table.publicView().moment.kind).toBe("dealing");
    expect(world.table.waitingFor()).toEqual({ kind: "deal_pause", at: world.clock.now() + DEAL_PAUSE });
  });

  it("a deal on show waits for its pause; lost, a nudge opens the first turn", () => {
    const world = openTable({ people: ["ann", "ben", "cid", "dan"] });
    const at = world.clock.now() + DEAL_PAUSE;
    expect(world.table.waitingFor()).toEqual({ kind: "deal_pause", at });

    world.clock.loseTimers();
    world.clock.advance(DEAL_PAUSE + 10_000);
    world.table.nudge();
    expect(turnOf(world)).toBeDefined();
    expect(world.table.waitingFor()).toEqual({ kind: "move_clock", at: world.clock.now() + MOVE_CLOCK + 1 });
  });

  it("a person's move clock that was lost: a nudge makes the timed-out move, and it counts as the clock's would", () => {
    const world = openTable({ people: ["ann", null, null, null] });
    for (let timeouts = 1; timeouts < cup.CUP_CONFIG.timeoutsToAutopilot; timeouts += 1) {
      world.clock.runUntil(() => turnOf(world)?.seat === 0);
      world.clock.advance(TIMED_OUT);
    }
    world.clock.runUntil(() => turnOf(world)?.seat === 0);
    const turn = turnOf(world)!;
    world.clock.loseTimers();
    world.clock.advance(MOVE_CLOCK);
    // Not past its clock yet: a nudge leaves the turn to its player.
    world.table.nudge();
    expect(turnOf(world)).toEqual(turn);
    world.clock.advance(10_000);

    world.table.nudge();
    expect(turnOf(world)?.turnId).not.toBe(turn.turnId);
    expect(controlOf(world, 0)).toBe("autopilot");
    const timedOut = world.updates.flatMap((update) => update.events).filter((entry) => entry.event.type === "TURN_TIMEOUT");
    expect(timedOut.filter((entry) => entry.event.type === "TURN_TIMEOUT" && entry.event.turnId === turn.turnId)).toHaveLength(1);
    // And the table goes on by itself.
    playOut(world);
  });

  it("a move the server makes for a bot, lost: a nudge makes it", () => {
    const world = openTable({ people: ["ann", null, null, null] });
    world.clock.runUntil(() => world.table.waitingFor()?.kind === "server_move");
    const updates = world.updates.length;
    world.clock.loseTimers();
    world.clock.advance(60_000);
    world.table.nudge();
    expect(world.updates.length).toBeGreaterThan(updates);
    expect(world.table.waitingFor()).toBeDefined();
  });

  it("a round over and not saved waits for its checkpoint, which no nudge saves; saved and lost, a nudge deals the next round", () => {
    const world = openTable({ holdCheckpoints: true });
    playWith(world, [], () => world.checkpoints.length === 1);
    const shownUntil = world.clock.now() + ROUND_PAUSE;
    expect(world.table.waitingFor()).toEqual({ kind: "checkpoint", at: shownUntil });
    world.clock.advance(ROUND_PAUSE + 60_000);
    world.table.nudge();
    expect(world.table.publicView().moment).toEqual({ kind: "round_result", round: 1 });

    const again = openTable({ holdCheckpoints: true });
    playWith(again, [], () => again.checkpoints.length === 1);
    again.table.checkpointSaved(1);
    expect(again.table.waitingFor()).toEqual({ kind: "next_deal", at: again.clock.now() + ROUND_PAUSE });
    again.clock.loseTimers();
    again.clock.advance(ROUND_PAUSE + 60_000);
    again.table.nudge();
    expect(again.table.publicView()).toMatchObject({ moment: { kind: "dealing" }, game: { currentRound: 2 } });
  });

  it("a table that is over, or disposed of, waits for nothing, and a nudge does nothing", () => {
    const over = openTable();
    playOut(over);
    expect(over.table.waitingFor()).toBeUndefined();
    const stopped = openTable({ clock: new FakeClock() });
    stopped.table.dispose();
    expect(stopped.table.waitingFor()).toBeUndefined();
    const updates = stopped.updates.length;
    stopped.table.nudge();
    expect(stopped.updates.length).toBe(updates);
  });

  it("whatever a table waits for comes within the margin while its timers run", () => {
    const world = openTable({ startsIn: COUNTDOWN });
    let worst = Number.NEGATIVE_INFINITY;
    playWith(world, ["ann", "cid"], () => {
      const wait = world.table.waitingFor();
      if (wait !== undefined) worst = Math.max(worst, world.clock.now() - wait.at);
      return world.table.state() === "complete";
    });
    expect(worst).toBeLessThanOrEqual(0);
  });
});

describe("the registry of tables passes all of it on", () => {
  it("a table opened again is sent with its notice; a pause reaches every table and every seat's connection", async () => {
    const net = new NetWorld();
    const [ann] = await net.connectAll(["ann"]);
    const first = net.open({ startsIn: -5_000, dealAttempt: 2 }, { openedBefore: true });
    const second = net.open({ tableNo: 8, people: ["eve", "fay", null, null] });
    expect(ann!.table()?.view.recovered).toEqual({ round: 1 });

    net.tables.pause(true);
    expect(ann!.table()?.view.paused).toBe(true);
    expect(net.tables.waitingFor(second)).toEqual({ kind: "deal_pause", at: net.clock.now() + DEAL_PAUSE });
    net.tables.pause(false);
    expect(ann!.table()?.view).not.toHaveProperty("paused");

    net.clock.loseTimers();
    net.clock.advance(DEAL_PAUSE + 10_000);
    net.tables.nudge(first);
    expect(ann!.table()?.view.moment).toEqual({ kind: "play" });
    expect(net.tables.waitingFor({ ...first, tableNo: 99 })).toBeUndefined();
    net.tables.nudge({ ...first, tableNo: 99 });
  });
});
