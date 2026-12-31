import { beforeEach, expect, it } from "vitest";

import { runCommand } from "../src/commands.ts";
import { World } from "./world.ts";

let world: World;
const run = (...args: string[]) => runCommand(args, { store: world.files, releases: world.releases, clock: world.host });

beforeEach(() => {
  world = new World();
});

it("puts a release in", () => {
  expect(run("enqueue", "8.4")).toBe("8.4 waits (id id-1)");
  expect(world.files.readPending()).toMatchObject({ version: "8.4", emergency: false });
  expect(run("enqueue", "8.4", "--emergency")).toBe("8.4 waits as an emergency (id id-2)");
});

it("says that a release runs already, and what no longer waits because of it", () => {
  expect(run("enqueue", "8.3")).toBe("8.3 already runs, nothing was queued");
  run("enqueue", "8.4");
  expect(run("enqueue", "8.3")).toBe("8.3 already runs, nothing was queued; 8.4 no longer waits");
  expect(run("status")).toContain("waiting: nothing");
});

it("says that a release is being put on already", () => {
  run("enqueue", "8.4");
  world.files.write("switching", { id: "id-1", from: "8.3", to: "8.4", stage: "forward", reason: null });
  expect(run("enqueue", "8.4")).toBe("8.4 is being put on already, nothing was queued");
  world.files.write("result", { version: "8.3", outcome: "applied", at: 0, reason: null, commandId: null, previousVersion: "8.4" });
  expect(run("rollback")).toBe("8.4 is being put on already, nothing was queued");
});

it("cancels, and says when there is nothing to cancel", () => {
  run("enqueue", "8.4");
  expect(run("cancel")).toBe("8.4 no longer waits");
  expect(run("cancel")).toBe("nothing was waiting");
});

it("rolls back", () => {
  world.files.write("result", { version: "8.3", outcome: "applied", at: 0, reason: null, commandId: null, previousVersion: "8.2" });
  expect(run("rollback")).toBe("8.2 waits as an emergency (id id-1)");
});

it("tells the whole state", () => {
  expect(run("status")).toBe("running: 8.3\nwaiting: nothing\nlast work: none\nrollback goes to: nothing");
  run("enqueue", "8.4");
  expect(run("status")).toContain("the game server says: nothing yet");
  world.decide("quiet");
  world.files.write("switching", { id: "x", from: "8.3", to: "8.4", stage: "checking", reason: null });
  world.files.write("result", { version: "8.5", outcome: "failed", at: 0, reason: "why", commandId: null, previousVersion: "8.2" });
  expect(run("status").split("\n")).toEqual([
    "running: 8.3",
    "waiting: 8.4 since 1970-01-01T00:16:40.000Z, the game server says: quiet",
    "switching: 8.3 -> 8.4 (checking)",
    "last work: 8.5 failed at 1970-01-01T00:00:00.000Z (why)",
    "rollback goes to: 8.2"
  ]);
});

it("does not pass off a decision about another release as one about this", () => {
  run("enqueue", "8.4", "--emergency");
  world.decide("ready");
  run("enqueue", "8.4");
  expect(run("status")).toContain("waiting: 8.4 (emergency) since 1970-01-01T00:16:40.000Z, the game server says: nothing yet");
});

it.each([[], ["enqueue"], ["enqueue", "../8.4"], ["enqueue", "8.4", "--now"], ["cancel", "8.4"], ["constructor"]])(
  "explains itself instead of guessing: %j",
  (...args) => {
    expect(() => run(...(args as string[]))).toThrow(/^Usage: updater enqueue/);
    expect(world.files.readPending()).toBeNull();
  }
);

