// A throwaway PostgreSQL in Docker for the tests that need a real one.
import { spawn, spawnSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

import { lookAtLog } from "./postgres-log.mjs";

const image = process.env.POSTGRES_DOCKER_IMAGE ?? "postgres:17-alpine";

/** Runs docker to its end and returns what it printed; throws with its own words when it fails. */
function docker(...args) {
  const result = spawnSync("docker", args, { encoding: "utf8" });
  if (result.error) throw new Error(`Docker is needed for the PostgreSQL tests: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`docker ${args[0]} failed: ${result.stderr.trim()}`);
  return result.stdout.trim();
}

/**
 * Calls `work` with a function that gives a database's address by its name; the server is gone afterwards, also when
 * this process is cut off: it runs until the pipe to it is closed, and a process that is killed closes its pipes too.
 * What the server said that no test expects is an error, for a test does not see it (`postgres-log.mjs`).
 */
export async function withDatabases(names, work) {
  const container = `domino-poker-postgres-test-${process.pid}`;
  const server = start(container);
  try {
    await untilReady(container, server);
    for (const name of names) docker("exec", container, "psql", "-U", "postgres", "-qc", `create database ${name}`);
    const port = docker("port", container, "5432/tcp").split(":").at(-1);
    const result = await work((name) => `postgres://postgres:postgres@127.0.0.1:${port}/${name}`);
    const unexpected = lookAtLog(container, "last-run");
    if (unexpected !== "") throw new Error(unexpected);
    return result;
  } finally {
    server.pipe.end();
    await server.end;
  }
}

/** Only its input is ours: `work` may hold this process for minutes, and nobody would read what the server says meanwhile. */
function start(container) {
  const run = spawn(
    "docker",
    [
      ...["run", "--rm", "--interactive", "--attach", "stdin", "--name", container, "--tmpfs", "/var/lib/postgresql/data:rw", "-p", "127.0.0.1::5432"],
      ...["-e", "POSTGRES_USER=postgres", "-e", "POSTGRES_PASSWORD=postgres", image],
      ...["sh", "-c", "docker-entrypoint.sh postgres -c fsync=off -c max_connections=300 & cat > /dev/null"]
    ],
    { stdio: ["pipe", "ignore", "pipe"] }
  );
  const server = { pipe: run.stdin, end: undefined, failure: undefined };
  let said = "";
  run.stderr.setEncoding("utf8").on("data", (text) => (said += text));
  // The end of the pipe is what it waits for: one that is broken already is no failure of its own.
  run.stdin.on("error", () => undefined);
  server.end = new Promise((ended) => {
    run.on("error", (error) => ended(`Docker is needed for the PostgreSQL tests: ${error.message}`));
    run.on("close", () => ended(`docker run failed: ${said.trim()}`));
  }).then((failure) => (server.failure = failure));
  return server;
}

// Over TCP: while the image prepares its data, a first server answers on the socket only and then stops.
async function untilReady(container, server) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (server.failure !== undefined) throw new Error(server.failure);
    if (spawnSync("docker", ["exec", container, "pg_isready", "-h", "127.0.0.1", "-U", "postgres"]).status === 0) return;
    await sleep(1000);
  }
  throw new Error("The PostgreSQL container did not become ready.");
}
