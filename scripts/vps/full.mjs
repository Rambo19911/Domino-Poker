// The real game on the fake VPS: installed the way it is today (one flat directory), turned
// into releases by setup.sh, then updated by the real deploy.sh from a throwaway clone that
// pushes to a throwaway origin. Slow: three real builds.

import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

import { ROOT, Vps, repoRoot, run, runBeside, until } from "./vps.mjs";

/** Until apps/server has its part of the update service, a shim answers for it. */
const serverHasUpdates = existsSync(`${repoRoot}/apps/server/src/update`);
const SHIM = "/srv/test/test-shim-update-status.mjs";
const minutes = (start) => `${((Date.now() - start) / 60_000).toFixed(1)} min`;

export async function full() {
  const vps = new Vps("upd-full");
  const say = (text) => console.log(`${new Date().toLocaleTimeString("lv")}  ${text}`);
  try {
    await vps.start();
    vps.writeEnv();
    const flatVersion = await installFlat(vps, say);
    await turnIntoReleases(vps, say, flatVersion);
    const clone = makeClone(vps);

    const second = await deploySecond(vps, say, clone, flatVersion);
    updaterTestsOnLinux(vps, say, second);
    addNotes(clone);
    await refusedNotes(vps, say, clone);
    await failedBuild(vps, say, clone, second);
    await deployThird(vps, say, clone, second);
    await rollBack(vps, say, clone, second);
    console.log("The full run holds.");
  } finally {
    if (process.env.KEEP !== "1") {
      vps.stop();
    }
  }
}

const vpsShell = (vps, script) => runBeside("docker", ["exec", vps.name, "bash", "-ec", script]);

/** Today's layout and today's build, as the deploy.sh in the repository root makes them. */
async function installFlat(vps, say) {
  const start = Date.now();
  run("git", ["-c", "core.autocrlf=false", "archive", "--format=tar", "--output", `${vps.directory}/flat.tar`, "HEAD"]);
  vps.copyIn(`${vps.directory}/flat.tar`, "/srv/flat.tar");
  const { status, output } = await vpsShell(vps, `cd ${ROOT}; tar xf /srv/flat.tar; rm /srv/flat.tar
printf 'NEXT_PUBLIC_MP_WS_URL=wss://x/ws\\nNEXT_PUBLIC_CUP_MODE=on\\nNEXT_PUBLIC_CLASSIC_MODE=on\\n' >apps/web/.env.production
npm ci --no-audit --no-fund
for name in packages/core packages/shared apps/server apps/web apps/admin; do npm run build --workspace $name; done
mkdir -p logs data; chown -R domino:domino ${ROOT}`);
  assert.equal(status, 0, output.slice(-3000));
  if (!serverHasUpdates) {
    say("TEST SHIM: apps/server/src/update does not exist yet; a shim answers /update/status and decides \"ready\"");
    vps.sh(`mkdir -p /etc/systemd/system/domino-poker.service.d
printf '[Service]\\nEnvironment=NODE_OPTIONS=--import=${SHIM}\\n' >/etc/systemd/system/domino-poker.service.d/test-shim.conf`);
  }
  vps.flatUnits();
  vps.caddy();
  const version = readFileSync(`${repoRoot}/VERSION`, "utf8").trim();
  await until("the real game runs flat", () => vps.served() === version, 60_000);
  say(`the real game ${version} runs in the flat layout (${minutes(start)})`);
  return version;
}

async function turnIntoReleases(vps, say, version) {
  const before = vps.sh(`df --output=used -k ${ROOT} | tail -1`).stdout;
  const gap = watchPorts(vps);
  vps.release("setup-remote.sh");
  assert.equal(vps.current(), version);
  assert.equal(vps.served(), version);
  const used = Number(vps.sh(`df --output=used -k ${ROOT} | tail -1`).stdout) - Number(before);
  say(`setup.sh: releases/${version} runs; ${await gap.stop()}; ${Math.round(used / 1024)} MB more on the disk`);
  const pids = vps.pids();
  vps.release("setup-remote.sh");
  assert.equal(vps.pids(), pids, "the second setup.sh restarted a service");
}

/** A clone inside `.cache/`, with a bare origin beside it: nothing here can reach the real one. */
function makeClone(vps) {
  const origin = `${vps.directory}/origin.git`;
  const clone = `${vps.directory}/clone`;
  mkdirSync(clone, { recursive: true });
  run("git", ["init", "--quiet", "--bare", origin]);
  run("git", ["push", "--quiet", origin, "HEAD:refs/heads/release-test"]);
  run("git", ["clone", "--quiet", "--branch", "release-test", origin, clone]);
  const git = (...args) => run("git", ["-C", clone, ...args]).stdout;
  git("config", "user.name", "Fake VPS");
  git("config", "user.email", "vps@example.invalid");
  return { directory: clone, git, pushed: () => run("git", ["-C", origin, "log", "-1", "--format=%s", "release-test"]).stdout };
}

const chunkStatus = (vps, chunk) => vps.sh(`curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/_next/static/${chunk}`).stdout;
const ownFiles = (vps, version) => vps.sh(`cat ${ROOT}/releases/${version}/apps/web/.next/own-static-files.txt`).stdout.split("\n");

/** With a changed package-lock.json, so the packages are installed anew. */
async function deploySecond(vps, say, clone, before) {
  writeFileSync(`${clone.directory}/package-lock.json`, `${readFileSync(`${clone.directory}/package-lock.json`, "utf8")}\n`);
  clone.git("commit", "--quiet", "--all", "--message", "another package-lock.json");
  clone.git("push", "--quiet", "origin", "HEAD:release-test");
  const start = Date.now();
  const packages = () => vps.sh(`cd ${ROOT}/releases/${before}; find node_modules -type f -newer VERSION -newermt '${new Date(start).toISOString()}' | head -3; find node_modules -type f | wc -l`).stdout;
  const packagesBefore = packages();
  const site = vps.watchSite(["/", "/update/status", "/daily/tasks"]);
  const gap = watchPorts(vps);
  const { status, output } = await vps.releaseBeside("deploy.sh", ["--no-notes"], { cwd: clone.directory });
  assert.equal(status, 0, output.slice(-4000));
  assert.match(output, /package-lock\.json changed: npm ci/);
  const downtime = await gap.stop();
  const { requests, bad, slowest } = await site.stop();
  const version = readFileSync(`${clone.directory}/VERSION`, "utf8").trim();
  assert.notEqual(version, before);
  assert.equal(vps.served(), version);
  assert.equal(vps.current(), version);
  assert.equal(clone.pushed(), `chore: release ${version}`);
  assert.equal(clone.git("status", "--porcelain"), "");
  assert.match(clone.git("show", "HEAD:apps/web/public/sw.js"), new RegExp(`domino-poker-v${version}"`));
  // Without a session /daily/tasks answers 401: that is the game server's own answer.
  const broken = bad.filter(([path, code]) => !(path === "/daily/tasks" && code === "401"));
  assert.deepEqual(broken, []);
  say(`deploy.sh ${before} -> ${version} in ${minutes(start)}: ${requests} requests through Caddy meanwhile, none failed, the slowest took ${slowest.toFixed(1)} s; ${downtime}`);

  assert.equal(packages(), packagesBefore, "the build changed the running release's packages");
  const fresh = new Set(ownFiles(vps, version));
  const old = ownFiles(vps, before).filter((name) => !fresh.has(name));
  assert.ok(old.length > 0, "both builds have the same files: this proves nothing");
  for (const chunk of old) {
    assert.equal(chunkStatus(vps, chunk), "200", chunk);
  }
  say(`next start serves all ${old.length} page files that only ${before} had`);
  return version;
}

/** Windows cannot make symbolic links without an administrator, so their tests run here. */
function updaterTestsOnLinux(vps, say, version) {
  const { output } = vps.sh(`cp -r ${ROOT}/releases/${version} /srv/linux; cd /srv/linux/tools/updater; NO_COLOR=1 npx vitest run 2>&1 | tail -8; rm -rf /srv/linux`);
  assert.match(output, /Tests .*passed/);
  assert.doesNotMatch(output, /failed|skipped/);
  say(`the updater's tests on Linux: ${/Tests .*passed[^\n]*/.exec(output)[0].replace(/\s+/g, " ")}`);
}

/** A stand-in for scripts/release-notes.ts: `fold` adds a file and deletes one, as the real one does. */
function addNotes({ directory, git }) {
  mkdirSync(`${directory}/changes/unreleased`, { recursive: true });
  writeFileSync(`${directory}/changes/unreleased/stub.md`, "a note\n");
  writeFileSync(
    `${directory}/scripts/release-notes.ts`,
    `import { existsSync, mkdirSync, renameSync } from "node:fs";
const [, , command, version] = process.argv;
if (existsSync(".git/refuse-notes")) process.exit(1);
if (command === "fold") {
  mkdirSync("release-notes", { recursive: true });
  renameSync("changes/unreleased/stub.md", "release-notes/" + version + ".md");
}
`
  );
  git("add", "--all");
  git("commit", "--quiet", "--message", "stub release notes");
  git("push", "--quiet", "origin", "HEAD:release-test");
}

async function refusedNotes(vps, say, clone) {
  writeFileSync(`${clone.directory}/.git/refuse-notes`, "");
  const { status, output } = await vps.releaseBeside("deploy.sh", [], { cwd: clone.directory });
  rmSync(`${clone.directory}/.git/refuse-notes`);
  assert.notEqual(status, 0);
  assert.match(output, /release notes: .* check' failed/);
  assert.doesNotMatch(output, /\[2\/5\]/);
  assert.equal(clone.git("status", "--porcelain"), "");
  say("missing release notes stop the deployment before anything changes");
}

async function failedBuild(vps, say, clone, running) {
  const file = `${clone.directory}/apps/server/src/index.ts`;
  writeFileSync(file, `${readFileSync(file, "utf8")}\nconst broken: number = "text";\n`);
  clone.git("commit", "--quiet", "--all", "--message", "break the build");
  clone.git("push", "--quiet", "origin", "HEAD:release-test");
  const pids = vps.pids();
  const { status, output } = await vps.releaseBeside("deploy.sh", [], { cwd: clone.directory });
  assert.notEqual(status, 0);
  assert.match(output, /\[3\/5\]/);
  assert.match(output, /The local files are as before/);
  assert.equal(readFileSync(`${clone.directory}/VERSION`, "utf8").trim(), running);
  assert.equal(clone.git("status", "--porcelain"), "");
  assert.equal(clone.pushed(), "break the build");
  assert.equal(vps.pids(), pids);
  assert.equal(vps.file("pending"), null);
  clone.git("revert", "--no-edit", "HEAD");
  clone.git("push", "--quiet", "origin", "HEAD:release-test");
  say("a build that fails: the local files are as before, no version is used up, the site is untouched");
}

/** The same packages now, so they are linked; and somebody plays, so the release waits. */
async function deployThird(vps, say, clone, before) {
  if (!serverHasUpdates) {
    vps.setPhase("quiet");
  }
  const start = Date.now();
  const deploying = vps.releaseBeside("deploy.sh", ["--now"], { cwd: clone.directory });
  if (!serverHasUpdates) {
    await until("the release waits", () => vps.file("pending"), 15 * 60_000);
    assert.equal(vps.file("pending").emergency, true);
    await sleep(7_000);
    assert.equal(vps.served(), before);
    vps.setPhase("ready");
  }
  const { status, output } = await deploying;
  assert.equal(status, 0, output.slice(-4000));
  assert.match(output, /package-lock\.json is the same: linking the packages/);
  const version = readFileSync(`${clone.directory}/VERSION`, "utf8").trim();
  assert.equal(vps.served(), version);
  assert.match(clone.git("show", "--name-status", "--format=", "HEAD"), new RegExp(`release-notes/${version}\\.md`));
  assert.equal(vps.sh(`cat ${ROOT}/current/release-notes/${version}.md`).stdout, "a note");
  const links = vps.sh(`stat -c %h ${ROOT}/current/node_modules/typescript/package.json`).stdout;
  assert.ok(Number(links) > 1, "the packages were copied, not linked");
  const size = vps.sh(`cd ${ROOT}/releases; du -sm ${before} ${version} | cut -f1 | tr '\\n' ' '`).stdout;
  say(`deploy.sh --now ${before} -> ${version} in ${minutes(start)} with linked packages (disk, MB: ${size})`);
}

async function rollBack(vps, say, clone, to) {
  const gap = watchPorts(vps);
  const { output } = vps.release("deploy.sh", ["--rollback"], { cwd: clone.directory });
  assert.equal(vps.served(), to, output);
  assert.equal(clone.git("status", "--porcelain"), "");
  say(`deploy.sh --rollback: ${to} runs again; ${await gap.stop()}`);
}

/** How long :4000 and :3000 did not answer, asked directly every 50 ms, past Caddy. */
function watchPorts(vps) {
  const file = `/srv/test/ports-${Date.now()}`;
  const loop = (port, path) =>
    `while [ -e ${file}.on ]; do curl -s -o /dev/null --max-time 30 -w "${port} %{http_code} $(date +%s%3N)\\n" http://127.0.0.1:${port}${path} >>${file} || true; sleep 0.05; done &`;
  vps.sh(`touch ${file} ${file}.on; (${loop(4000, "/health")}\n${loop(3000, "/")}) >/dev/null 2>&1 </dev/null`);
  return {
    stop: async () => {
      vps.sh(`rm ${file}.on`);
      await sleep(500);
      const lines = vps.sh(`cat ${file}`).stdout.split("\n").map((line) => line.split(" "));
      const gap = (port) => {
        const down = lines.filter(([at, status]) => at === port && status !== "200").map(([, , time]) => Number(time));
        return down.length === 0 ? 0 : (Math.max(...down) - Math.min(...down)) / 1000;
      };
      return `game server away for ${gap("4000").toFixed(1)} s, web client for ${gap("3000").toFixed(1)} s`;
    }
  };
}
