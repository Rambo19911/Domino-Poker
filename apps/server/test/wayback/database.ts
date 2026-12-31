import { execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { Client, type QueryResultRow } from "pg";

export type Rows = <Row extends QueryResultRow>(sql: string, values?: readonly unknown[]) => Promise<readonly Row[]>;

export interface Database {
  readonly url: string;
  readonly rows: Rows;
  stop(): Promise<void>;
}

const IMAGE = process.env.POSTGRES_DOCKER_IMAGE ?? "postgres:17-alpine";
const HANGS_MS = 180_000;
/** What the database said that no test sees. */
const LOG = fileURLToPath(new URL("../../../../scripts/postgres-log.mjs", import.meta.url));

/**
 * An empty PostgreSQL in a container that is gone with this process, however that ends: it runs until the pipe to it is
 * closed, and a process that is killed closes its pipes too. `WAY_BACK_CONTAINER` and `WAY_BACK_PORTS` (`55495-55499`)
 * give it a name and a port that others on this computer leave alone.
 */
export async function startDatabase(): Promise<Database> {
  const container = `${process.env.WAY_BACK_CONTAINER ?? "domino-way-back"}-${process.pid}`;
  const docker = spawn(
    "docker",
    [
      ...["run", "--rm", "--interactive", "--name", container, "--publish", `127.0.0.1:${process.env.WAY_BACK_PORTS ?? ""}:5432`],
      ...["--tmpfs", "/var/lib/postgresql/data:rw", "--env", "POSTGRES_PASSWORD=postgres", IMAGE],
      ...["sh", "-c", "docker-entrypoint.sh postgres -c fsync=off & cat > /dev/null"]
    ],
    { stdio: ["pipe", "ignore", "pipe"] }
  );
  let said = "";
  docker.stderr.setEncoding("utf8").on("data", (chunk: string) => (said += chunk));
  let ended = false;
  const end = once(docker, "close").then(() => (ended = true));

  const limit = Date.now() + HANGS_MS;
  for (;;) {
    const open = await connect(container).catch(() => undefined);
    if (open !== undefined) {
      const { url, client } = open;
      return {
        url,
        rows: async (sql, values = []) => (await client.query(sql, [...values])).rows,
        stop: async () => {
          await client.end();
          const log = spawnSync(process.execPath, [LOG, container, "way-back"], { encoding: "utf8" });
          docker.stdin.end();
          await end;
          if (log.status !== 0) throw new Error(`${log.stdout}${log.stderr}`);
        }
      };
    }
    if (ended || Date.now() > limit) {
      docker.stdin.end();
      throw new Error(`No PostgreSQL in Docker (${IMAGE}).\n${said.slice(-2_000)}`);
    }
    await sleep(200);
  }
}

/** Fails until the server is there. Over TCP, for while the image prepares its data another one answers inside the container. */
async function connect(container: string): Promise<{ readonly url: string; readonly client: Client }> {
  const address = execFileSync("docker", ["port", container, "5432/tcp"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  const url = `postgres://postgres:postgres@${address}/postgres`;
  const client = new Client({ connectionString: url, connectionTimeoutMillis: 5_000 });
  await client.connect();
  return { url, client };
}
