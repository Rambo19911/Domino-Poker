import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

/**
 * `scripts/release-notes.ts` as the deploy script runs it: a process of its own
 * in a git repository. It lives here because the root has no test runner.
 */
const SCRIPT = fileURLToPath(new URL("../../../../scripts/release-notes.ts", import.meta.url));

describe("scripts/release-notes.ts", { timeout: 60_000 }, () => {
  let repo: string;

  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), "release-notes-"));
    git("init", "-q");
    commit("feat: before any release", "apps/web/lib/old.ts");
    commit("chore: bump version to 8.3", "VERSION");
  });
  afterEach(() => rmSync(repo, { recursive: true, force: true }));

  function git(...args: string[]): string {
    return execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.test", "-c", "commit.gpgsign=false", ...args], {
      cwd: repo,
      encoding: "utf8"
    });
  }
  function write(path: string, text: string): void {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), text);
  }
  function commit(subject: string, ...paths: string[]): void {
    for (const path of paths) write(path, subject);
    git("add", "-A");
    git("commit", "-q", "-m", subject);
  }
  const note = (name: string, type: string, text: string, audience = "players"): void =>
    write(`changes/unreleased/${name}.md`, `---\ntype: ${type}\naudience: ${audience}\n---\n${text}\n`);
  function run(...args: string[]): { status: number | null; out: string; err: string } {
    const { status, stdout, stderr } = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: repo, encoding: "utf8" });
    return { status, out: stdout, err: stderr };
  }
  const read = (path: string): string => readFileSync(join(repo, path), "utf8");
  const files = (path: string): string[] => (existsSync(join(repo, path)) ? readdirSync(join(repo, path)).sort() : []);

  describe("check", () => {
    it("passes when nothing a player could notice was committed since the last release", () => {
      commit("docs: words", "README.md");
      commit("refactor(core): the same", "packages/core/src/a.ts");
      expect(run("check")).toMatchObject({ status: 0, err: "" });
    });

    it("stops with the list of the feat: and fix: commits when there is no note", () => {
      commit("feat(cup): chat", "apps/web/lib/chat.ts");
      commit("fix!: the timer", "packages/core/src/timer.ts");
      commit("chore: tidy", "apps/web/lib/tidy.ts");
      const { status, err } = run("check");
      expect(status).toBe(1);
      expect(err).toContain("feat(cup): chat");
      expect(err).toContain("fix!: the timer");
      expect(err).toContain("--no-notes");
      expect(err).not.toMatch(/tidy|before any release/);
    });

    it("counts from the newest release, whichever of the two names its commit has", () => {
      commit("feat(cup): chat", "apps/web/lib/chat.ts");
      commit("chore: release 8.4", "VERSION");
      expect(run("check").status).toBe(0);
      commit("fix(cup): chat", "apps/web/lib/chat.ts");
      const { status, err } = run("check");
      expect(status).toBe(1);
      expect(err).not.toContain("feat(cup): chat");
    });

    it("passes with a note, for players or internal, and with --no-notes", () => {
      commit("feat(cup): chat", "apps/web/lib/chat.ts");
      expect(run("check", "--no-notes").status).toBe(0);
      note("chat", "feature", "Chat.", "internal");
      expect(run("check").status).toBe(0);
    });

    it("asks no note for commits that ship nothing: tests, tools, documents", () => {
      commit("feat(deploy): releases in directories", "deploy/build.sh", "scripts/x.mjs", "tools/a.ts", ".github/ci.yml");
      commit("fix(e2e): waits", "tests/e2e/a.spec.ts", "apps/server/test/a.test.ts", "apps/web/lib/a.test.tsx", "packages/core/README.md");
      expect(run("check").status).toBe(0);
      commit("feat(deploy): and the server's part", "deploy/build.sh", "apps/server/src/ā.ts");
      expect(run("check").status).toBe(1);
    });

    it("stops at a broken note and names every one, even with --no-notes", () => {
      note("bad", "bug", "x");
      note("worse", "fix", "a **b");
      note("good", "fix", "x");
      const { status, err } = run("check", "--no-notes");
      expect(status).toBe(1);
      expect(err).toContain("changes/unreleased/bad.md:2: ");
      expect(err).toContain("changes/unreleased/worse.md:5: ");
      expect(err).not.toContain("good");
      expect(err).not.toMatch(/ {4}at /);
    });

    it("stops at a file that would be overlooked", () => {
      write("changes/unreleased/chat.txt", "Chat.");
      expect(run("check")).toMatchObject({ status: 1, err: expect.stringContaining("changes/unreleased/chat.txt") });
    });

    it("stops at a broken release file: the server would not show it", () => {
      write("release-notes/8.2.md", "nothing");
      expect(run("check")).toMatchObject({ status: 1, err: expect.stringContaining("release-notes/8.2.md:1: ") });
    });

    it("works from a folder inside the repository", () => {
      commit("feat(cup): chat", "apps/web/lib/chat.ts");
      const { status } = spawnSync(process.execPath, [SCRIPT, "check"], { cwd: join(repo, "apps/web") });
      expect(status).toBe(1);
    });
  });

  describe("fold", () => {
    beforeEach(() => {
      note("b-chat", "feature", "Chat.\n\n- Emoji.");
      note("a-slots", "feature", "Slots.");
      note("timer", "change", "20 seconds.");
      note("twice", "fix", "No player twice.");
      note("speed", "change", "Faster start.", "internal");
    });
    const players = /^---\nversion: 8\.4\nbuilt: \d{4}-\d\d-\d\d\n---\n## New\n- Slots\.\n- Chat\.\n- Emoji\.\n## Fixes\n- No player twice\.\n## Changes\n- 20 seconds\.\n$/;
    const internal = /^---\nversion: 8\.4\nbuilt: \d{4}-\d\d-\d\d\n---\n## Changes\n- Faster start\.\n$/;

    it("writes the players' and the internal file and removes the folded notes", () => {
      expect(run("fold", "8.4")).toMatchObject({ status: 0, err: "" });
      expect(read("release-notes/8.4.md")).toMatch(players);
      expect(read("release-notes/internal/8.4.md")).toMatch(internal);
      expect(files("changes/unreleased")).toEqual([]);
      expect(files("release-notes")).toEqual(["8.4.md", "internal"]);
    });

    it("ends in the same state when run twice, or after it was cut short", () => {
      const slots = read("changes/unreleased/a-slots.md");
      run("fold", "8.4");
      const first = read("release-notes/8.4.md");
      expect(run("fold", "8.4").status).toBe(0);
      expect(read("release-notes/8.4.md")).toBe(first);
      write("changes/unreleased/a-slots.md", slots);
      expect(run("fold", "8.4").status).toBe(0);
      expect(read("release-notes/8.4.md")).toBe(first);
      expect(files("changes/unreleased")).toEqual([]);
    });

    it("writes a release without entries when there are no notes", () => {
      rmSync(join(repo, "changes"), { recursive: true });
      expect(run("fold", "8.4").status).toBe(0);
      expect(read("release-notes/8.4.md")).toMatch(/^---\nversion: 8\.4\nbuilt: .*\n---\n$/);
    });

    it("touches nothing when one note is broken", () => {
      note("bad", "bug", "x");
      expect(run("fold", "8.4").status).toBe(1);
      expect(files("changes/unreleased")).toHaveLength(6);
      expect(files("release-notes")).toEqual([]);
    });

    it.each([["../8.4"], ["8"], [undefined]])("refuses %j as a version", (version) => {
      expect(run("fold", ...(version === undefined ? [] : [version]))).toMatchObject({
        status: 1,
        err: expect.stringContaining("version")
      });
      expect(files("changes/unreleased")).toHaveLength(5);
    });
  });

  it("explains itself when asked for something it does not know", () => {
    expect(run("publish")).toMatchObject({ status: 1, err: expect.stringContaining("Usage") });
    expect(run("check", "--no-note")).toMatchObject({ status: 1, err: expect.stringContaining("Usage") });
  });
});
