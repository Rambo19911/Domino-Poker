import { readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

import { afterAll, describe, expect, it, vi } from "vitest";

import { logMpQueued } from "../../src/rooms/mpActionLog.js";
import { flush, RoomWorld } from "../lightning/wholeGames.js";

/** The log of all that is done in a room, which the server writes only when asked to as it starts. */
const dir = vi.hoisted(() => {
  process.env.MP_ACTION_LOG = "1";
  return (process.env.MP_ACTION_LOG_DIR = `${process.env.TEMP ?? process.env.TMPDIR ?? "/tmp"}/eye-log-${process.pid}`);
});

afterAll(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

describe("the log of a room's actions", () => {
  it("says nothing of Crystal Eye: neither that a seat has it nor what became of a press", async () => {
    const lines: string[] = [];
    for (const method of ["log", "warn"] as const) vi.spyOn(console, method).mockImplementation((line: string) => void lines.push(line));
    const world = new RoomWorld({ eye: async () => new Map([["ann", "owls"]]) });
    const ann = await world.connect("ann");
    await world.seat([ann], 1);
    await world.start(ann);
    while (world.state()!.currentTurn?.playerId !== "1") world.step([ann]);
    const press = { type: "OPEN_EYE", roomId: world.roomId, turnId: world.state()!.currentTurn!.turnId, seat: 1, back: 0 };
    // Taken, repeated and refused.
    for (const requestId of ["eye-1", "eye-1", "eye-2"]) world.say(ann, { ...press, requestId });
    await flush();
    // One that would have come while the engine was at work.
    logMpQueued(0, { ...press, type: "OPEN_EYE", gameId: world.roomId, requestId: "eye-3", playerId: "1", now: 0, target: 1 });
    expect(world.state()!.eye!.opened).toHaveLength(1);
    world.step([ann]);

    const written = [...lines, ...readdirSync(dir).map((file) => readFileSync(join(dir, file), "utf8"))].join("\n");
    expect(written).toContain("SUBMIT_BID p=1");
    expect(written).not.toMatch(/eye/iu);
  });
});
