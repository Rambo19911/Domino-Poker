// The fake VPS as an object: starts the container, runs things in it, and gives the real
// release scripts what they need to reach it over ssh.

import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

export const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "../..").replaceAll("\\", "/");
/** Throwaway keys and clones; `.cache/` is not in git. */
export const workDirectory = `${repoRoot}/.cache/vps`;
export const ROOT = "/opt/domino-poker";
export const SITE = "upd.localhost";
export const SERVICES = ["domino-poker", "domino-web", "domino-admin"];
const IMAGE = "upd-vps";

/** Git Bash on Windows: a plain `bash` may be the one of WSL. */
const windowsBash = "C:/Program Files/Git/bin/bash.exe";
const bash = process.env.BASH_PATH ?? (process.platform === "win32" && existsSync(windowsBash) ? windowsBash : "bash");

/** Runs a program to its end; its output is returned, and shown when it fails. */
export function run(program, args, { input, cwd = repoRoot, env = {}, allowFailure = false } = {}) {
  const result = spawnSync(program, args, {
    input,
    cwd,
    encoding: "utf8",
    env: { ...process.env, ...env },
    maxBuffer: 256 * 1024 * 1024
  });
  if (result.error) {
    throw new Error(`Could not run ${program}: ${result.error.message}`);
  }
  if (result.status !== 0 && !allowFailure) {
    throw new Error(`${program} ${args.join(" ").slice(0, 200)} exited with ${result.status}\n${result.stdout}${result.stderr}`);
  }
  return { status: result.status, output: `${result.stdout}${result.stderr}`.trim(), stdout: result.stdout.trim() };
}

/** The same without blocking, for work that is watched while it runs. */
export function runBeside(program, args, { cwd = repoRoot, env = {} } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, { cwd, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    for (const stream of [child.stdout, child.stderr]) {
      stream.on("data", (chunk) => (output += chunk));
    }
    child.on("error", reject);
    child.on("close", (status) => resolve({ status, output: output.trim() }));
  });
}

export async function until(what, check, limitMs = 30_000) {
  const start = Date.now();
  for (;;) {
    const value = await check();
    if (value) {
      return { value, ms: Date.now() - start };
    }
    if (Date.now() - start > limitMs) {
      throw new Error(`not in ${limitMs / 1000} s: ${what}`);
    }
    await sleep(100);
  }
}

export class Vps {
  constructor(name) {
    this.name = name;
    this.directory = `${workDirectory}/${name}`;
  }

  async start() {
    run("docker", ["build", "--quiet", "--tag", IMAGE, "scripts/vps"]);
    this.stop();
    mkdirSync(this.directory, { recursive: true });
    // Limits: other work runs on this PC at the same time.
    run("docker", [
      ...["run", "--detach", "--name", this.name, "--hostname", "vps", "--privileged", "--cgroupns=private"],
      ...["--tmpfs", "/run", "--tmpfs", "/tmp", "--cpus", "4", "--memory", "6g"],
      ...["--publish", "127.0.0.1::22", "--publish", "127.0.0.1::443", IMAGE]
    ]);
    this.sshPort = this.port(22);
    this.httpsPort = this.port(443);
    this.siteUrl = `https://${SITE}:${this.httpsPort}`;
    await until("systemd is up", () => /running|degraded/.test(this.sh("systemctl is-system-running", { allowFailure: true }).output));
    this.allowSsh();
    this.copyIn("scripts/vps/inside", "/srv/test");
    this.sh("sed -i 's/\\r$//' /srv/test/*; chmod 755 /srv/test/*.sh");
  }

  /** Removes the container, its key and its clone. */
  stop() {
    run("docker", ["rm", "--force", "--volumes", this.name], { allowFailure: true });
    rmSync(this.directory, { recursive: true, force: true, maxRetries: 5 });
  }

  port(inside) {
    return run("docker", ["port", this.name, `${inside}/tcp`]).stdout.split("\n")[0].split(":").at(-1).trim();
  }

  /** Runs a bash script in the container as root. */
  sh(script, options = {}) {
    return run("docker", ["exec", "--interactive", this.name, "bash", "-s"], { ...options, input: `set -eo pipefail\n${script}\n` });
  }

  copyIn(from, to) {
    run("docker", ["cp", `${from}`, `${this.name}:${to}`]);
  }

  allowSsh() {
    const key = `${this.directory}/key`;
    run("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", key]);
    this.sh(`install -d -m 700 /root/.ssh; cat >/root/.ssh/authorized_keys <<'KEY'
${readFileSync(`${key}.pub`, "utf8").trim()}
KEY
chmod 600 /root/.ssh/authorized_keys; systemctl start ssh`);
    const hostKey = this.sh("cut -d' ' -f1,2 /etc/ssh/ssh_host_ed25519_key.pub").stdout;
    writeFileSync(`${this.directory}/known_hosts`, `[127.0.0.1]:${this.sshPort} ${hostKey}\n`);
    this.target = {
      DEPLOY_TARGET_FILE: "/nonexistent",
      DEPLOY_HOST: "127.0.0.1",
      DEPLOY_PORT: this.sshPort,
      DEPLOY_USER: "root",
      DEPLOY_KEY: key,
      DEPLOY_KNOWN_HOSTS: `${this.directory}/known_hosts`,
      DEPLOY_SITE_URL: this.siteUrl
    };
  }

  /** Runs a script of deploy/release on this PC against this server, like the owner does. */
  release(script, args = [], { cwd = repoRoot, allowFailure = false } = {}) {
    return run(bash, [`deploy/release/${script}`, ...args], { cwd, env: this.target, allowFailure });
  }

  releaseBeside(script, args = [], { cwd = repoRoot } = {}) {
    return runBeside(bash, [`deploy/release/${script}`, ...args], { cwd, env: this.target });
  }

  /** A throwaway .env with everything the deployment checks for, and the database it names. */
  writeEnv() {
    this.sh(`systemctl start postgresql
password=$(head -c 18 /dev/urandom | base64 | tr -d '/+=')
runuser -u postgres -- psql -q -c "create role domino login password '$password'" -c "create database domino owner domino"
install -d -o domino -g domino ${ROOT}
cat >${ROOT}/.env <<ENV
NODE_ENV=production
DATABASE_URL=postgres://domino:$password@127.0.0.1:5432/domino
SERVER_HOST=127.0.0.1
SERVER_PORT=4000
TRUST_PROXY=true
CUP_MODE=on
CLASSIC_MODE=on
ENV
chown domino:domino ${ROOT}/.env; chmod 600 ${ROOT}/.env`);
  }

  /** The units as they were before the releases: the same ones without `current`. */
  flatUnits() {
    for (const name of SERVICES) {
      const unit = readFileSync(`${repoRoot}/deploy/${name}.service`, "utf8")
        .replaceAll("\r\n", "\n")
        .replaceAll("/opt/domino-poker/current", "/opt/domino-poker")
        .replace(/^TimeoutStopSec=.*\n/m, "");
      this.sh(`cat >/etc/systemd/system/${name}.service <<'UNIT'\n${unit}\nUNIT`);
    }
    this.sh(`systemctl daemon-reload; systemctl enable --quiet --now ${SERVICES.join(" ")}`);
  }

  /** Caddy with the production example's own routes; only the names differ (a local certificate). */
  caddy() {
    const file = readFileSync(`${repoRoot}/deploy/Caddyfile.example`, "utf8").replaceAll("\r\n", "\n").replaceAll("tavs-domens.lv", SITE);
    this.sh(`mkdir -p /etc/caddy /var/log/caddy
cat >/etc/caddy/Caddyfile <<'CADDY'
{
	skip_install_trust
}
${file}
CADDY
cat >/etc/systemd/system/caddy.service <<'UNIT'
[Service]
Environment=HOME=/root
ExecStart=/usr/bin/caddy run --config /etc/caddy/Caddyfile --adapter caddyfile
ExecReload=/usr/bin/caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile --force
UNIT
systemctl daemon-reload; systemctl start caddy`);
  }

  updater(command) {
    return this.sh(`${ROOT}/updater/updater ${command}`).stdout;
  }

  file(name) {
    const text = this.sh(`cat ${ROOT}/update/${name}.json 2>/dev/null || true`).stdout;
    return text === "" ? null : JSON.parse(text);
  }

  current() {
    return this.sh(`basename "$(readlink ${ROOT}/current)"`).stdout;
  }

  served() {
    const { stdout } = this.sh("curl -s --max-time 2 http://127.0.0.1:4000/update/status || true");
    return stdout === "" ? null : JSON.parse(stdout).version;
  }

  pids() {
    return this.sh(`systemctl show --property MainPID --value ${SERVICES.join(" ")}`).stdout;
  }

  setPhase(phase) {
    this.sh(`echo ${phase} >/srv/test/phase`);
  }

  /**
   * Asks through Caddy, from inside, ten times a second until `stop()`: how a player's
   * requests fare. Every line is `<url> <status> <seconds>`.
   */
  watchSite(paths) {
    const file = `/srv/test/watch-${Date.now()}`;
    const loops = paths.map(
      (path) => `while [ -e ${file}.on ]; do curl -sk -o /dev/null --max-time 60 --resolve ${SITE}:443:127.0.0.1 -w '${path} %{http_code} %{time_total}\\n' https://${SITE}${path} >>${file} || true; sleep 0.1; done &`
    );
    this.sh(`touch ${file}.on ${file}; (${loops.join("\n")}) >/dev/null 2>&1 </dev/null`);
    return {
      stop: async () => {
        this.sh(`rm ${file}.on`);
        await sleep(1500);
        const lines = this.sh(`cat ${file}`).stdout.split("\n").map((line) => line.split(" "));
        return {
          requests: lines.length,
          bad: lines.filter(([, status]) => status !== "200"),
          slowest: Math.max(...lines.map(([, , seconds]) => Number(seconds)))
        };
      }
    };
  }
}
