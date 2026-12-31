import { update } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { compareVersions, healthProblem, nextAction, previousAfter, releasesToDelete, supersede } from "../src/decide.ts";
import type { Seen } from "../src/decide.ts";
import type { Command, Decision, Pending, Phase, Switching } from "../src/shapes.ts";

const pending: Pending = { id: "p1", version: "8.4", emergency: false, builtAt: 100, firstPendingAt: 200 };
const switching: Switching = { id: "p1", from: "8.3", to: "8.4", stage: "forward", reason: null };
const command: Command = { id: "c1", kind: "cancel", at: 300 };
const decided = (phase: Phase, pendingId = "p1"): Decision => ({
  pendingId,
  version: "8.4",
  phase,
  deadline: null,
  forced: false,
  since: 0
});
const seen = (part: Partial<Seen>): Seen => ({
  switching: null,
  current: null,
  pending: null,
  decision: null,
  command: null,
  lastCommandId: null,
  refusals: 0,
  ...part
});

describe("nextAction", () => {
  it("does nothing when nothing waits, whatever the server decided earlier", () => {
    expect(nextAction(seen({ decision: decided("ready"), refusals: 9 }))).toEqual({ kind: "nothing" });
  });

  it.each(["idle", "blocked", "quiet", "countdown", "stalled"] as const)("does nothing in phase %s", (phase) => {
    expect(nextAction(seen({ pending, decision: decided(phase) }))).toEqual({ kind: "nothing" });
  });

  it("switches when the server is ready for this very release", () => {
    expect(nextAction(seen({ pending, decision: decided("ready") }))).toEqual({ kind: "switch", pending });
  });

  it("does not take a decision about another release for this one", () => {
    expect(nextAction(seen({ pending, decision: decided("ready", "older") }))).toEqual({ kind: "nothing" });
  });

  it("switches without a decision only at the third refused connection in a row", () => {
    expect(nextAction(seen({ pending, refusals: 2 }))).toEqual({ kind: "nothing" });
    expect(nextAction(seen({ pending, refusals: 3 }))).toEqual({ kind: "switch", pending });
  });

  it("does a command before a switch, and each command once", () => {
    const ready = { pending, decision: decided("ready"), command };
    expect(nextAction(seen(ready))).toEqual({ kind: "command", command });
    expect(nextAction(seen({ ...ready, lastCommandId: "c1" }))).toEqual({ kind: "switch", pending });
  });

  it("takes out a release that runs already, whatever else would switch to it", () => {
    const left = { pending, current: "8.4", decision: decided("ready"), refusals: 9 };
    expect(nextAction(seen(left))).toEqual({ kind: "drop", pending });
    expect(nextAction(seen({ ...left, command }))).toEqual({ kind: "command", command });
    expect(nextAction(seen({ ...left, switching }))).toEqual({ kind: "resume", switching });
    expect(nextAction(seen({ ...left, current: "8.3" }))).toEqual({ kind: "switch", pending });
  });

  it("finishes an interrupted switch before anything else", () => {
    expect(nextAction(seen({ switching, pending, command, decision: decided("ready") }))).toEqual({
      kind: "resume",
      switching
    });
  });
});

describe("supersede", () => {
  const next = { id: "p2", version: "8.5", emergency: false, builtAt: 900 };

  it("starts the wait now when nothing waited", () => {
    expect(supersede(null, next, 1000)).toEqual({ ...next, firstPendingAt: 1000 });
  });

  it("keeps the beginning of the wait and the emergency of the release it replaces", () => {
    expect(supersede({ ...pending, emergency: true }, next, 1000)).toEqual({
      ...next,
      emergency: true,
      firstPendingAt: 200
    });
  });

  it("can itself be the emergency", () => {
    expect(supersede(pending, { ...next, emergency: true }, 1000).emergency).toBe(true);
  });
});

describe("previousAfter", () => {
  it("is the release that ran before a newer one", () => {
    expect(previousAfter({ from: "8.9", to: "8.10", known: "8.8" })).toBe("8.9");
  });
  it("is nothing after a rollback, so that a second press does not bring the bad release back", () => {
    expect(previousAfter({ from: "8.10", to: "8.9", known: "8.9" })).toBeNull();
  });
  it("stays when the same release was put in again", () => {
    expect(previousAfter({ from: "8.4", to: "8.4", known: "8.3" })).toBe("8.3");
  });
  it("stays when it is not known what ran before", () => {
    expect(previousAfter({ from: null, to: "8.4", known: "8.3" })).toBe("8.3");
  });
});

describe("releasesToDelete", () => {
  it("keeps the three newest by number, not by text", () => {
    expect(releasesToDelete(["8.10", "8.8", "8.9", "8.11", "9.0"], [])).toEqual(["8.9", "8.8"]);
  });
  it("never deletes one that is still needed, however old", () => {
    expect(releasesToDelete(["8.1", "8.2", "8.3", "8.4", "8.5"], ["8.1", null])).toEqual(["8.2"]);
  });
});

describe("healthProblem", () => {
  const status = (version: string) => ({ status: 200, body: JSON.stringify({ version }) });
  const good = { health: { status: 200, body: "" }, update: status("8.4"), web: { status: 200, body: "" } };

  it("is nothing when the game server, its version and the web client answer", () => {
    expect(healthProblem(good, "8.4")).toBeNull();
    expect(healthProblem({ ...good, web: { status: 404, body: "" } }, "8.4")).toBeNull();
  });

  it.each([
    ["the server refuses", { ...good, health: "refused" as const }, "/health: refused"],
    ["the server is unwell", { ...good, health: { status: 503, body: "" } }, "/health: 503"],
    ["another version answers", { ...good, update: status("8.3") }, "/update/status: version 8.3 instead of 8.4"],
    ["the version is not served", { ...good, update: { status: 404, body: "{}" } }, "/update/status: 404"],
    ["the version is not readable", { ...good, update: { status: 200, body: "<html>" } }, "/update/status: version unknown instead of 8.4"],
    ["the web client is silent", { ...good, web: "silent" as const }, "web client: silent"],
    ["the web client is broken", { ...good, web: { status: 500, body: "" } }, "web client: 500"]
  ])("names the problem when %s", (_name, answers, problem) => {
    expect(healthProblem(answers, "8.4")).toBe(problem);
  });

  it("asks for no version when none is expected: a release from before the service has no /update/status", () => {
    expect(healthProblem({ ...good, update: { status: 404, body: "" } }, null)).toBeNull();
  });
});

it("orders versions as the shared package does", () => {
  for (const [a, b] of [["8.9", "8.10"], ["8.10", "8.9"], ["9.0", "8.99"], ["8.4", "8.4"]] as const) {
    expect(Math.sign(compareVersions(a, b))).toBe(Math.sign(update.compareVersions(a, b)));
  }
});
