// The fast scenarios: the real units, setup.sh, updater, sudo and Caddy under a real
// systemd, with stub releases that are built in no time.

import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";

import { ROOT, SERVICES, Vps, run, until } from "./vps.mjs";

/** The updater looks every five seconds; after this long it has looked at least once. */
const ONE_TURN_MS = 6_500;

export async function fast() {
  const vps = new Vps("upd-fast");
  const started = Date.now();

  // Every scenario goes on from where the one before ended, so the first failure ends the run.
  async function scenario(name, check) {
    const start = Date.now();
    try {
      const note = await check();
      console.log(`ok    ${name}${note ? ` - ${note}` : ""} (${((Date.now() - start) / 1000).toFixed(1)} s)`);
    } catch (error) {
      console.log(`FAIL  ${name}\n${vps.sh("journalctl -u domino-updater -n 25 --no-pager -o cat", { allowFailure: true }).output}`);
      throw error;
    }
  }

  const build = (version, behaviour = "good") => vps.sh(`/srv/test/stub-release.sh ${ROOT}/releases/${version} ${version} ${behaviour}`);
  const finished = (version, limit) =>
    until(`${version} is done`, () => vps.file("result")?.version === version && !vps.file("pending") && !vps.file("switching"), limit);
  const everything = () => ({
    pids: vps.pids(),
    files: vps.sh(`cd ${ROOT}; { find . -path ./update -prune -o -printf '%p %m %u %g %l\\n'; find . -path ./update -prune -o -type f -print0 | xargs -0 sha256sum; } | sort | sha256sum; sha256sum /etc/sudoers.d/* /etc/systemd/system/domino-*`).stdout
  });

  try {
    await vps.start();
    vps.writeEnv();
    vps.sh(`/srv/test/stub-release.sh ${ROOT} 8.1; rm ${ROOT}/apps/web/.next/own-static-files.txt`);
    vps.flatUnits();
    vps.caddy();
    await until("the flat layout runs", () => vps.served() === "8.1");
    console.log(`The fake VPS runs a flat 8.1 after ${((Date.now() - started) / 1000).toFixed(1)} s.`);

    await scenario("setup.sh turns the flat layout into releases", () => {
      vps.release("setup-remote.sh");
      assert.equal(vps.current(), "8.1");
      assert.equal(vps.served(), "8.1");
      assert.match(vps.sh(`readlink /proc/$(systemctl show -p MainPID --value domino-web)/cwd`).stdout, /releases\/8\.1\/apps\/web$/);
      vps.sh(`echo '# edited by hand' >>${ROOT}/.env`);
      assert.match(vps.updater("status"), /^running: 8\.1\nwaiting: nothing/);
    });

    await scenario("a second setup.sh changes nothing and restarts no game service", () => {
      const before = everything();
      vps.release("setup-remote.sh");
      assert.deepEqual(everything(), before);
    });

    await scenario("domino may restart the three services and nothing else", () => {
      const list = vps.sh("sudo -l -U domino").stdout;
      assert.match(list, /NOPASSWD: \/usr\/bin\/systemctl restart domino-poker domino-web domino-admin$/);
      for (const command of ["systemctl stop domino-poker", "systemctl restart ssh", "systemctl restart domino-poker domino-web domino-admin ssh", "id"]) {
        assert.notEqual(vps.sh(`runuser -u domino -- sudo -n ${command}`, { allowFailure: true }).status, 0, command);
      }
      assert.notEqual(vps.sh(`runuser -u domino -- mv ${ROOT}/updater ${ROOT}/x`, { allowFailure: true }).status, 0);
    });

    await scenario("a release is put on; no request through Caddy fails meanwhile", async () => {
      build("8.2", "slow-start");
      const watch = vps.watchSite(["/", "/update/status"]);
      await sleep(1000);
      vps.updater("enqueue 8.2");
      await finished("8.2");
      const { requests, bad, slowest } = await watch.stop();
      assert.equal(vps.served(), "8.2");
      const result = vps.file("result");
      assert.deepEqual([result.outcome, result.previousVersion], ["applied", "8.1"]);
      assert.deepEqual(bad, []);
      assert.ok(slowest > 1, `the restart was not seen: slowest ${slowest} s`);
      return `${requests} requests, all 200, the slowest waited ${slowest.toFixed(1)} s`;
    });

    await scenario("without lb_try_duration the same restart gives 502 (the check can fail)", async () => {
      vps.sh("sed -i.good '/lb_try_duration/d' /etc/caddy/Caddyfile; systemctl reload caddy");
      const watch = vps.watchSite(["/update/status"]);
      vps.sh(`sudo -u domino sudo -n /usr/bin/systemctl restart ${SERVICES.join(" ")}`);
      await until("up again", () => vps.served() === "8.2");
      const { bad } = await watch.stop();
      vps.sh("mv /etc/caddy/Caddyfile.good /etc/caddy/Caddyfile; systemctl reload caddy");
      assert.ok(bad.some(([, status]) => status === "502"));
      return `${bad.length} times 502`;
    });

    await scenario("open pages of the old release still get their files, only its own ones", () => {
      const chunk = (version) => vps.sh(`curl -s http://127.0.0.1:3000/_next/static/chunks/${version}.js`).stdout;
      assert.equal(chunk("8.1"), "chunk of 8.1");
      assert.equal(chunk("8.2"), "chunk of 8.2");
    });

    for (const phase of ["quiet", "blocked", "stalled"]) {
      await scenario(`phase ${phase}: nothing happens`, async () => {
        vps.setPhase(phase);
        if (phase === "quiet") {
          build("8.3");
          vps.updater("enqueue 8.3");
        }
        await until("the server decided", () => vps.file("decision")?.phase === phase);
        const before = vps.pids();
        await sleep(ONE_TURN_MS);
        assert.equal(vps.pids(), before);
        assert.equal(vps.current(), "8.2");
      });
    }

    await scenario("a second release takes the place of the first, which never runs", async () => {
      const first = vps.file("pending");
      build("8.4");
      vps.updater("enqueue 8.4");
      assert.equal(vps.file("pending").firstPendingAt, first.firstPendingAt);
      vps.setPhase("ready");
      await finished("8.4");
      assert.equal(vps.served(), "8.4");
      const starts = vps.sh("journalctl -u domino-poker -o cat --no-pager | grep 'stub server'").stdout;
      assert.ok(!starts.includes("8.3"), starts);
      const chunk = vps.sh("curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/_next/static/chunks/8.1.js").stdout;
      assert.equal(chunk, "404", "files of two releases ago must not pile up");
    });

    await scenario("the updater is killed in the middle of the restart and ends the switch", async () => {
      build("8.5", "slow-start");
      // The running 8.4 gets a slow stop for this one restart.
      vps.sh("mkdir -p /etc/systemd/system/domino-poker.service.d; printf '[Service]\\nExecStop=/bin/sleep 3\\n' >/etc/systemd/system/domino-poker.service.d/slow.conf; systemctl daemon-reload");
      vps.updater("enqueue 8.5");
      const killed = vps.sh(`for i in $(seq 1 200); do
  if [ "$(basename "$(readlink ${ROOT}/current)")" = 8.5 ]; then
    grep stage ${ROOT}/update/switching.json; systemctl kill --signal=KILL --kill-whom=all domino-updater; exit 0
  fi; sleep 0.05
done; exit 1`).stdout;
      assert.match(killed, /forward/);
      await finished("8.5");
      vps.sh("rm -r /etc/systemd/system/domino-poker.service.d; systemctl daemon-reload");
      assert.deepEqual([vps.served(), vps.current(), vps.file("result").outcome], ["8.5", "8.5", "applied"]);
      assert.match(vps.sh("journalctl -u domino-updater -o cat --no-pager").stdout, /going on with the interrupted switch to 8\.5/);
    });

    await scenario("a server that does not run is switched without its decision", async () => {
      vps.setPhase("quiet");
      build("8.6");
      vps.sh("systemctl stop domino-poker");
      vps.updater("enqueue 8.6");
      const { ms } = await finished("8.6");
      vps.setPhase("ready");
      assert.equal(vps.served(), "8.6");
      assert.ok(ms > 8_000, "three checks take at least two pauses of five seconds");
    });

    await scenario("old releases are deleted, three stay", () => {
      const left = vps.sh(`ls ${ROOT}/releases`).stdout.split("\n");
      assert.deepEqual(left, ["8.4", "8.5", "8.6"]);
    });

    await scenario("the rollback command brings the release before back", async () => {
      vps.updater("rollback");
      assert.equal(vps.file("pending").emergency, true);
      await finished("8.5");
      assert.equal(vps.served(), "8.5");
      assert.equal(vps.file("result").previousVersion, null);
    });

    await scenario("a release that does not start is rolled back and marked failed", async () => {
      build("8.7", "broken");
      vps.updater("enqueue 8.7");
      await finished("8.7", 90_000);
      const result = vps.file("result");
      assert.equal(vps.served(), "8.5");
      assert.equal(vps.current(), "8.5");
      assert.equal(result.outcome, "failed");
      return result.reason;
    });

    await scenario("setup.sh --back restores the flat layout", () => {
      vps.release("setup-remote.sh", ["--back"]);
      assert.equal(vps.served(), "8.1");
      assert.equal(vps.sh(`readlink /proc/$(systemctl show -p MainPID --value domino-poker)/cwd`).stdout, ROOT);
      assert.equal(vps.sh(`ls -d ${ROOT}/releases ${ROOT}/current ${ROOT}/updater /etc/sudoers.d/domino-updater 2>/dev/null || true; grep UPDATE_DIR ${ROOT}/.env || true`).stdout, "");
    });

    await scenario("setup.sh killed again and again on its way ends the same", async () => {
      run("git", ["-c", "core.autocrlf=false", "archive", "--format=tar", "--output", `${vps.directory}/setup.tar`, "HEAD", "deploy", "tools/updater"]);
      vps.copyIn(`${vps.directory}/setup.tar`, "/srv/setup.tar");
      vps.sh("mkdir /srv/setup; tar xf /srv/setup.tar -C /srv/setup --no-same-owner");
      const states = new Set();
      for (let ms = 80; ms <= 1040; ms += 80) {
        vps.sh(`timeout -s KILL ${ms / 1000} bash /srv/setup/deploy/release/setup.sh`, { allowFailure: true });
        states.add(vps.sh(`ls ${ROOT} ${ROOT}/releases /etc/sudoers.d; systemctl cat domino-poker | grep Working; systemctl is-active domino-updater || true`, { allowFailure: true }).output);
      }
      vps.release("setup-remote.sh");
      assert.equal(vps.current(), "8.1");
      assert.equal(vps.served(), "8.1");
      assert.match(vps.sh("readlink /proc/$(systemctl show -p MainPID --value domino-poker)/cwd").stdout, /releases\/8\.1$/);
      assert.equal(vps.sh(`grep -c '^UPDATE_DIR=' ${ROOT}/.env`).stdout, "1");
      assert.equal(vps.sh("systemctl is-active domino-updater").stdout, "active");
      return `13 kills, ${states.size} different states on the way`;
    });

    await scenario("--remove-flat deletes the flat files only; then there is no way back", () => {
      vps.release("setup-remote.sh", ["--remove-flat"]);
      assert.deepEqual(vps.sh(`ls -A ${ROOT}`).stdout.split("\n").sort(), [".env", "current", "data", "logs", "releases", "update", "updater"]);
      assert.equal(vps.served(), "8.1");
      assert.match(vps.release("setup-remote.sh", ["--back"], { allowFailure: true }).output, /the flat files are gone/);
      assert.equal(vps.served(), "8.1");
    });
  } finally {
    if (process.env.KEEP !== "1") {
      vps.stop();
    }
  }
  console.log(`All fast scenarios hold (${((Date.now() - started) / 1000).toFixed(0)} s).`);
}
