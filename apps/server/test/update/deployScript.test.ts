import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

/**
 * `deploy/release/deploy.sh` as it is run on the developer's PC, with somebody else at work in the same folder while the
 * server builds. A small repository of its own, a folder as its origin, and an `ssh` that sends nothing: what would go to
 * the server lands beside the repository. It lives here because the root has no test runner.
 */
const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
/** Git Bash on Windows: a plain `bash` may be the one of WSL. */
const BASH = process.platform === "win32" ? "C:/Program Files/Git/bin/bash.exe" : "bash";
const hasBash = spawnSync(BASH, ["--version"]).status === 0;
/** Not needed on the server, so deploy.sh leaves it out. */
const NOT_SENT = "Screenshots/lobby.txt";

const SSH = `#!/usr/bin/env bash
echo "\${!#}" >>"$BOX/asked"
case "\${!#}" in
  "tar xzf - "*) rm -rf "$BOX/upload"; mkdir "$BOX/upload"; tar xzf - -C "$BOX/upload" ;;
  "bash -s -- prepare "*) cat >/dev/null; . "$BOX/meanwhile.sh" ;;
  "bash -s -- build "*) cat >"$BOX/builder" ;;
  *) cat >/dev/null ;;
esac
`;
/** Refuses to run when another `ssh` than the one above would be found. */
const RUN = `bin="$(cd ../bin && pwd)"; PATH="$bin:$PATH"
[ "$(command -v ssh)" = "$bin/ssh" ] || { echo "not the ssh of this test"; exit 99; }
exec bash deploy/release/deploy.sh "$@"`;

describe.skipIf(!hasBash)(`deploy/release/deploy.sh${hasBash ? "" : " (skipped: there is no bash here)"}`, { timeout: 120_000 }, () => {
  let box: string;
  let repo: string;
  let env: NodeJS.ProcessEnv;
  let folders: string[];

  beforeEach(() => {
    box = mkdtempSync(join(tmpdir(), "deploy-")).replaceAll("\\", "/");
    repo = `${box}/repo`;
    env = {
      ...process.env,
      BOX: box,
      HOME: box,
      GIT_CONFIG_GLOBAL: `${box}/gitconfig`,
      GIT_CONFIG_NOSYSTEM: "1",
      DEPLOY_TARGET_FILE: `${box}/target.env`,
      DEPLOY_HOST: "stub.invalid",
      DEPLOY_KEY: `${box}/key`,
      DEPLOY_SITE_URL: "https://stub.invalid",
      DEPLOY_BRANCH: ""
    };
    // Line ends as on the PC the releases come from.
    writeFileSync(`${box}/gitconfig`, "[user]\nname = T\nemail = t@example.test\n[core]\nautocrlf = true\nsafecrlf = false\n[init]\ndefaultBranch = main\n");
    writeFileSync(`${box}/target.env`, "");
    writeFileSync(`${box}/key`, "no key");
    mkdirSync(`${box}/bin`);
    writeFileSync(`${box}/bin/ssh`, SSH);
    chmodSync(`${box}/bin/ssh`, 0o755);
    for (const name of ["deploy.sh", "lib.sh", "build-release.sh", ".gitattributes"]) {
      cpSync(join(ROOT, "deploy/release", name), `${repo}/deploy/release/${name}`);
    }
    write("scripts/release-notes.ts", `import ${JSON.stringify(new URL("../../../../scripts/release-notes.ts", import.meta.url).href)};\n`);
    write("VERSION", "10.0\n");
    write("apps/web/public/sw.js", 'const CACHE = "domino-poker-v10.0";\n');
    write("changes/unreleased/chat.md", "---\ntype: feature\naudience: players\n---\nChat.\n");
    write("work.txt", "one\n");
    write("other.txt", "one\n");
    write(NOT_SENT, "a picture\n");
    execFileSync("git", ["init", "-q", "--bare", `${box}/origin.git`], { env });
    git("init", "-q");
    git("add", "-A");
    git("commit", "-q", "-m", "start");
    git("remote", "add", "origin", `${box}/origin.git`);
    git("push", "-q", "origin", "main");
    folders = foldersOfGit();
  }, 60_000);
  // However a deployment ends, nothing of its own stays behind.
  afterEach(() => {
    const left = { folders: foldersOfGit(), worktrees: git("worktree", "list").split("\n").length };
    rmSync(box, { recursive: true, force: true, maxRetries: 5 });
    expect(left).toEqual({ folders, worktrees: 1 });
  }, 60_000);

  function git(...args: string[]): string {
    return execFileSync("git", args, { cwd: repo, env, encoding: "utf8" }).trimEnd();
  }
  function write(path: string, text: string): void {
    mkdirSync(dirname(`${repo}/${path}`), { recursive: true });
    writeFileSync(`${repo}/${path}`, text);
  }
  /** Runs deploy.sh. `meanwhile` happens in the repository as the server begins its work; `exit 1` there fails that work. */
  function deploy(meanwhile = "", ...args: string[]): { status: number | null; out: string } {
    writeFileSync(`${box}/asked`, "");
    writeFileSync(`${box}/meanwhile.sh`, `${meanwhile}\n`);
    const { status, stdout, stderr } = spawnSync(BASH, ["-c", RUN, "deploy", ...args], { cwd: repo, env, encoding: "utf8" });
    if (status === 99) throw new Error(stdout);
    return { status, out: stdout + stderr };
  }
  const foldersOfGit = (): string[] =>
    readdirSync(`${repo}/.git`, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  const read = (path: string): string | null =>
    existsSync(`${repo}/${path}`) ? readFileSync(`${repo}/${path}`, "utf8").replaceAll("\r\n", "\n") : null;
  const lines = (text: string): string[] => text.split("\n").filter((line) => line !== "");
  const subjects = (branch = "main"): string[] => lines(git("log", "--format=%s", branch));
  const pushed = (): string[] => (git("fetch", "-q"), subjects("origin/main"));
  const sentFiles = (): string[] =>
    readdirSync(`${box}/upload`, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name).replaceAll("\\", "/").slice(`${box}/upload/`.length))
      .sort();
  const queued = (): boolean => readFileSync(`${box}/asked`, "utf8").includes("enqueue");

  it("makes one commit of the release, sends exactly what it holds, pushes and queues it", () => {
    const { status, out } = deploy();
    expect(out).toMatch(/\[1\/5\][^]*\[2\/5\] Version 10\.1[^]*\[3\/5\][^]*\[4\/5\][^]*\[5\/5\]/);
    expect(status).toBe(0);
    expect(subjects()).toEqual(["chore: release 10.1", "start"]);
    expect(pushed()).toEqual(subjects());
    expect(queued()).toBe(true);
    expect(git("status", "--porcelain")).toBe("");

    expect(read("VERSION")).toBe("10.1\n");
    expect(read("apps/web/public/sw.js")).toContain('"domino-poker-v10.1"');
    expect(read("changes/unreleased/chat.md")).toBeNull();
    expect(read("release-notes/10.1.md")).toContain("- Chat.");

    const committed = lines(git("ls-tree", "-r", "--name-only", "HEAD")).filter((path) => path !== NOT_SENT);
    expect(sentFiles()).toEqual(committed.sort());
    for (const path of committed) expect(readFileSync(`${box}/upload/${path}`, "utf8").trimEnd(), path).toBe(git("show", `HEAD:${path}`));
  });

  it("leaves what others staged and edited during a build that fails", () => {
    const { status, out } = deploy("echo mine >new.txt; echo two >>work.txt; git add new.txt work.txt; echo two >>other.txt; exit 1");
    expect(status).not.toBe(0);
    expect(out).toContain("the version was not used up");
    expect([read("new.txt"), read("work.txt"), read("other.txt")]).toEqual(["mine\n", "one\ntwo\n", "one\ntwo\n"]);
    expect(git("status", "--porcelain")).toBe("A  new.txt\n M other.txt\nM  work.txt");
    expect([subjects(), queued()]).toEqual([["start"], false]);
  });

  it("stops at a commit made during the build and leaves it, and what was done after it", () => {
    const { status, out } = deploy('echo two >>work.txt; git commit -qam "their work"; echo three >>work.txt');
    expect(status).not.toBe(0);
    expect(out).toContain("HEAD moved during the build");
    expect(git("show", "--name-only", "--format=%s", "HEAD")).toBe("their work\n\nwork.txt");
    expect(read("work.txt")).toBe("one\ntwo\nthree\n");
    expect(git("status", "--porcelain")).toBe(" M work.txt");
    expect([read("VERSION"), pushed(), queued()]).toEqual(["10.0\n", ["start"], false]);
  });

  it("takes nothing into the release that others staged or edited during the build", () => {
    const builder = "deploy/release/build-release.sh";
    const { status } = deploy(`echo mine >new.txt; git add new.txt; echo two >>work.txt; echo half done >>${builder}; echo next >changes/unreleased/next.md`);
    expect(status).toBe(0);
    expect(sentFiles()).not.toContain("new.txt");
    expect(readFileSync(`${box}/builder`, "utf8").trimEnd()).toBe(git("show", `HEAD:${builder}`));
    expect(pushed()).toEqual(["chore: release 10.1", "start"]);
    expect(lines(git("show", "--name-only", "--no-renames", "--format=", "HEAD"))).toEqual([
      "VERSION",
      "apps/web/public/sw.js",
      "changes/unreleased/chat.md",
      "release-notes/10.1.md",
      "release-notes/internal/10.1.md"
    ]);
    expect(git("status", "--porcelain")).toBe(` M ${builder}\nA  new.txt\n M work.txt\n?? changes/`);
    expect(read("work.txt")).toBe("one\ntwo\n");
  });

  it("stops when a file of the release itself was edited during the build, and leaves the edit", () => {
    const { status, out } = deploy("echo More. >>changes/unreleased/chat.md");
    expect(status).not.toBe(0);
    expect(out).toContain("changes/unreleased/chat.md");
    expect(out).toContain("the version was not used up");
    expect(read("changes/unreleased/chat.md")).toMatch(/Chat\.\nMore\.\n$/);
    expect(git("status", "--porcelain")).toBe(" M changes/unreleased/chat.md");
    expect([subjects(), queued()]).toEqual([["start"], false]);
  });

  it.each(["TERM", "KILL"])("goes on after a deployment that was cut off (%s)", (signal) => {
    expect(deploy(`echo two >>work.txt; git add work.txt; kill -${signal} $PPID; exit 1`).status).not.toBe(0);
    expect(git("status", "--porcelain")).toBe("M  work.txt");
    git("commit", "-q", "-m", "their work");
    expect(deploy().status).toBe(0);
    expect(pushed()).toEqual(["chore: release 10.1", "their work", "start"]);
  });

  it("does not begin while another deployment runs from the same folder", () => {
    const { status } = deploy('[ ! -e "$BOX/second" ] || exit 0; bash deploy/release/deploy.sh >"$BOX/second" 2>&1 || echo "it stopped" >>"$BOX/second"');
    expect(status).toBe(0);
    expect(readFileSync(`${box}/second`, "utf8")).toContain("it stopped");
    expect(lines(readFileSync(`${box}/asked`, "utf8")).filter((command) => command.includes("-- prepare"))).toHaveLength(1);
    expect(pushed()).toEqual(["chore: release 10.1", "start"]);
  });
});
