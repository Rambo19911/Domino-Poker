import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { afterAll, describe, expect, it, vi } from "vitest";

import { LEASH, startServer, type Release, type Server } from "./server.js";

/** The way back is worth asking only if a release that fails is named, with what it said, and leaves nothing behind. */

/** Only for a server that hangs on purpose. */
const SOON_MS = 5_000;
const ANSWERS = `require("node:http").createServer((_, response) => response.end("{}")).listen(process.env.SERVER_PORT); console.log("pid " + process.pid);`;
const STOPS = `process.on("SIGTERM", () => process.exit(0));`;

const directories: string[] = [];
afterAll(() => directories.forEach((directory) => rmSync(directory, { recursive: true, force: true })));

/** A release whose server is this code. */
function release(code: string): Release {
  const directory = mkdtempSync(join(tmpdir(), "way-back-"));
  directories.push(directory);
  mkdirSync(join(directory, "apps/server/dist"), { recursive: true });
  writeFileSync(join(directory, "apps/server/dist/index.js"), code);
  return { name: "release 1.2", directory };
}
const start = (code: string, hangsMs?: number): Promise<Server> => startServer(release(code), "postgres://nowhere", hangsMs);

/** Whether the server that said its number is still there. */
function isRunning(said: string): boolean {
  try {
    return process.kill(Number(/pid (\d+)/u.exec(said)![1]), 0);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
    return false;
  }
}

describe.concurrent("a server of a release", () => {
  it("that ends as it starts is named, with what it said last", async () => {
    const failed = start(`console.log("first"); console.error('column "avatar" does not exist'); process.exit(3);`);
    await expect(failed).rejects.toThrow(/^release 1\.2 did not start: it ended with 3\.[^]*first[^]*column "avatar" does not exist/u);
  });

  it("that never answers is given up, and does not go on", async () => {
    const failed = (await start(`console.log("pid " + process.pid); setInterval(() => {}, 1_000);`, SOON_MS).catch((error: Error) => error.message)) as string;
    expect(failed).toMatch(/^release 1\.2 did not start: after 5 s \/health gives no answer\./u);
    expect(isRunning(failed)).toBe(false);
  });

  it("that runs without its database has not started, and the words are its own", async () => {
    const failed = start(`require("node:http").createServer((_, response) => response.writeHead(503).end("no database")).listen(process.env.SERVER_PORT);`, SOON_MS);
    await expect(failed).rejects.toThrow("release 1.2 did not start: after 5 s /health gives 503 no database.");
  });

  it("whose port was taken by another program meanwhile is started again", async () => {
    const server = await start(`const { existsSync, writeFileSync } = require("node:fs"); const mark = __dirname + "/taken";
      if (!existsSync(mark)) { writeFileSync(mark, ""); console.error("listen EADDRINUSE"); process.exit(1); } ${ANSWERS} ${STOPS}`);
    await server.stop();
    expect(server.log()).not.toContain("EADDRINUSE");
  });

  it("that ended by itself in the middle is named, however quietly it went", async () => {
    const quiet = release(`${ANSWERS} setInterval(() => require("node:fs").existsSync(__dirname + "/end") && process.exit(0), 100);`);
    const server = await startServer(quiet, "postgres://nowhere");
    writeFileSync(join(quiet.directory, "apps/server/dist/end"), "");
    await vi.waitFor(() => expect(isRunning(server.log())).toBe(false), 20_000);
    await sleep(1_000);
    await expect(server.stop()).rejects.toThrow("release 1.2 did not go on: it ended with 0.");
  });

  it("is told to stop as on the live site, and has the time to end its work", async () => {
    const server = await start(`${ANSWERS} process.on("SIGTERM", () => setTimeout(() => { console.log("all is written"); process.exit(0); }, 100));`);
    await server.stop();
    expect(server.log()).toContain("all is written");
  });

  it("that does not stop is named, and does not go on", async () => {
    const server = await start(`${ANSWERS} process.on("SIGTERM", () => {});`, SOON_MS);
    await expect(server.stop()).rejects.toThrow("release 1.2 did not stop in 5 s.");
    expect(isRunning(server.log())).toBe(false);
  });

  it("knows what of its words were errors", async () => {
    const server = await start(`console.error("it failed"); ${ANSWERS} ${STOPS}`);
    await server.stop();
    expect(server.errors()).toBe("it failed\n");
  });

  it("is started again as the same release, and what it said and did wrong before is not forgotten", async () => {
    const server = await start(`console.error("it failed"); ${ANSWERS} ${STOPS}`);
    for (const starts of [2, 3]) {
      await server.restart();
      await server.send({}, "/health");
      expect(server.errors()).toBe("it failed\n".repeat(starts));
    }
    await server.stop();
    const pids = [...server.log().matchAll(/pid (\d+)/gu)].map(([said]) => said);
    expect(new Set(pids).size).toBe(3);
    expect(pids.filter(isRunning)).toEqual([]);
  });

  it("lives at the moment it is told to when it is started again, and at that of now after that", async () => {
    const at = Date.UTC(2027, 0, 1);
    const server = await start(`console.log([Date.now(), +new Date(), +new Date(5)].join()); ${ANSWERS} ${STOPS}`);
    await server.restart(at);
    await server.restart();
    await server.stop();
    const [first, second, third] = [...server.log().matchAll(/^(\d+),(\d+),5$/gmu)].map(([, now, date]) => [Number(now) - Date.now(), Number(date) - Number(now), Number(now) - at]);
    for (const [ahead, apart] of [first!, third!]) expect([Math.abs(ahead!) < 60_000, apart! < 1_000]).toEqual([true, true]);
    expect([second![2]! >= 0 && second![2]! < 60_000, second![1]! < 1_000]).toEqual([true, true]);
  });

  it("writes no mail to anybody", async () => {
    const server = await start(`${ANSWERS} ${STOPS} fetch("https://nowhere.invalid/emails", { method: "POST" }).then(({ ok }) => console.log("taken: " + ok));`);
    await server.stop();
    expect(server.log()).toContain("taken: true");
  });

  it("sees nothing of this computer's own settings", async () => {
    process.env.RESEND_API_KEY = "a real one";
    const server = await start(`${ANSWERS} console.log(JSON.stringify(process.env)); ${STOPS}`);
    delete process.env.RESEND_API_KEY;
    await server.stop();
    expect(server.log()).toContain("postgres://nowhere");
    expect(server.log()).not.toContain("a real one");
  });

  it("ends with whoever started it, however that ended", async () => {
    const child = spawn(process.execPath, ["--import", LEASH, "-e", `process.send("up"); setInterval(() => {}, 1_000);`], { stdio: ["ignore", "ignore", "ignore", "ipc"] });
    await once(child, "message");
    child.disconnect();
    await once(child, "exit");
  });
});
