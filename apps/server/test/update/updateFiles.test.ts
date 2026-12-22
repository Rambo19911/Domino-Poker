import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { runningVersion } from "../../src/update/runningVersion.js";
import { UpdateFiles } from "../../src/update/UpdateFiles.js";

let dir: string;
let logged: string[];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "update-files-"));
  logged = [];
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

const log = (line: string): void => void logged.push(line);
const pending = { id: "p1", version: "8.4", emergency: false, builtAt: 1, firstPendingAt: 1 };
const decision = { pendingId: "p1", version: "8.4", phase: "countdown" as const, deadline: 9, forced: false, since: 1 };

describe("UpdateFiles", () => {
  it("reads what the updater wrote, and nothing where there is no file", () => {
    const files = new UpdateFiles(dir, log);
    expect([files.pending(), files.decision(), files.command(), files.result(), files.mailed()]).toEqual([null, null, null, null, null]);

    writeFileSync(join(dir, "pending.json"), JSON.stringify(pending));

    expect(files.pending()).toEqual(pending);
    expect(logged).toEqual([]);
  });

  it("keeps its own files for the next process, and leaves no other file behind", () => {
    const files = new UpdateFiles(dir, log);
    const command = { id: "c1", kind: "cancel" as const, at: 5 };
    files.writeDecision(decision);
    files.writeDecision({ ...decision, deadline: 10 });
    files.writeCommand(command);
    files.writeMailed({ failed: "8.4@5", stalled: null });

    const next = new UpdateFiles(dir, log);
    expect(next.decision()).toEqual({ ...decision, deadline: 10 });
    expect(next.command()).toEqual(command);
    expect(next.mailed()).toEqual({ failed: "8.4@5", stalled: null });
    expect(readdirSync(dir).sort()).toEqual(["command.json", "decision.json", "mailed.json"]);
  });

  it("no decision is no file, however often it is said", () => {
    const files = new UpdateFiles(dir, log);
    files.writeDecision(decision);
    files.writeDecision(null);
    files.writeDecision(null);
    expect(readdirSync(dir)).toEqual([]);
  });

  it.each([
    ["not JSON", "{"],
    ["not a release", JSON.stringify({ ...pending, version: "../../etc" })]
  ])("a file that is %s counts as nothing and is logged once, not on every read", (_name, content) => {
    const files = new UpdateFiles(dir, log);
    writeFileSync(join(dir, "pending.json"), content);

    expect([files.pending(), files.pending(), files.pending()]).toEqual([null, null, null]);

    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatch(/^\[update\] pending\.json cannot be read and counts as nothing: ./);
    expect(logged[0]).not.toContain("\n");
  });

  it("a file that breaks again after it was good is logged again", () => {
    const files = new UpdateFiles(dir, log);
    for (const content of ["{", JSON.stringify(pending), "{"]) {
      writeFileSync(join(dir, "pending.json"), content);
      files.pending();
    }
    expect(logged).toHaveLength(2);
  });
});

describe("runningVersion", () => {
  const module = (): string => pathToFileURL(join(dir, "apps", "server", "dist", "update", "module.js")).href;

  it("is the VERSION of the release the module is in, wherever the process was started", () => {
    writeFileSync(join(dir, "VERSION"), "8.4\n");
    expect(runningVersion(log, module())).toBe("8.4");
    expect(logged).toEqual([]);
  });

  it("is the repository's own by default", () => {
    const release = join(fileURLToPath(new URL("../..", import.meta.url)), "..", "..");
    expect(runningVersion(log)).toBe(readFileSync(join(release, "VERSION"), "utf8").trim());
  });

  it("a server without a usable VERSION still runs, as 0.0, and says so", () => {
    writeFileSync(join(dir, "VERSION"), "v8.4-beta");
    expect(runningVersion(log, module())).toBe("0.0");
    expect(logged).toHaveLength(1);
  });
});
