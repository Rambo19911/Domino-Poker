import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";

import { Client } from "pg";
import { afterEach, describe, expect, it } from "vitest";

/** Here, for these are the tests that always have Docker: the database `scripts/test-database.mjs` gives to all the others. */

const SCRIPT = new URL("../../../../scripts/test-database.mjs", import.meta.url).href;

let run: ChildProcess;
const containers = (): string => execFileSync("docker", ["ps", "--all", "--filter", `name=^/domino-poker-postgres-test-${run.pid}$`, "--format", "{{.Names}}"], { encoding: "utf8" }).trim();

afterEach(() => {
  run.kill("SIGKILL");
  if (containers() !== "") execFileSync("docker", ["rm", "--force", "--volumes", containers()]);
});

/** What the other program said of a failure. */
let said: string;

/** Another program that takes two databases and does `work` with them. */
function take(work: string, settings: NodeJS.ProcessEnv = {}): void {
  const code = `import { withDatabases } from ${JSON.stringify(SCRIPT)};
    await withDatabases(["one", "two"], async (address) => { process.send(address("two")); ${work} }).catch(({ message }) => console.error(message));
    process.disconnect();`;
  run = spawn(process.execPath, ["--input-type=module", "--eval", code], { stdio: ["ignore", "ignore", "pipe", "ipc"], env: { ...process.env, ...settings } });
  said = "";
  run.stderr!.setEncoding("utf8").on("data", (text: string) => (said += text));
}

/** Its address of the second one, once both are there. */
async function takeDatabases(work: string): Promise<string> {
  take(work);
  const [address] = (await once(run, "message")) as [string];
  return address;
}

describe("the throwaway database of the tests", () => {
  it("has the databases that were asked for, and is gone when the work is done", async () => {
    const client = new Client({ connectionString: await takeDatabases(`await new Promise((done) => process.once("message", done));`) });
    await client.connect();
    expect((await client.query("SELECT current_database() AS name")).rows).toEqual([{ name: "two" }]);
    await client.end();
    run.send("done");
    expect(await once(run, "exit")).toEqual([0, null]);
    expect(containers()).toBe("");
  });

  it("is gone when the work fails, and the failure is told", async () => {
    await takeDatabases(`throw new Error("the work failed");`);
    await once(run, "close");
    expect([said, containers()]).toEqual(["the work failed\n", ""]);
  });

  it("tells of what no test sees: a transaction that was left open", async () => {
    const client = new Client({ connectionString: await takeDatabases(`await new Promise((done) => process.once("message", done));`) });
    await client.connect();
    for (const step of ["BEGIN", "BEGIN"]) await client.query(step);
    await client.end();
    run.send("done");
    await once(run, "close");
    expect(said).toContain("1 x WARNING: there is already a transaction in progress");
    expect(containers()).toBe("");
  });

  it("that Docker does not give is told at once, in Docker's words", async () => {
    take("", { POSTGRES_DOCKER_IMAGE: "Not An Image" });
    await once(run, "close");
    expect(said).toMatch(/^docker run failed: .*invalid reference format/u);
  });

  it("is gone soon after whoever took it was cut off in the middle", async () => {
    await takeDatabases(`await new Promise(() => setInterval(() => {}, 1_000));`);
    expect(containers()).not.toBe("");
    run.kill("SIGKILL");
    await expect.poll(containers, { timeout: 20_000, interval: 500 }).toBe("");
  });
});
