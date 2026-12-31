import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { resolveServerUrl } from "../../lib/mp/serverUrl";

const LAUNCHER = fileURLToPath(new URL("../../../../start-domino-poker.bat", import.meta.url));
const onWindows = process.platform === "win32";

/**
 * The launcher's settings: all that stands before its first check. What comes after them stops whatever listens on its ports
 * and starts programs, so that must never run here.
 */
function settings(): string {
  const [head, ...rest] = readFileSync(LAUNCHER, "utf8").split('if not exist "package.json"');
  if (head === undefined || rest.length !== 1 || /^\s*(call|start|powershell|npm)\b/imu.test(head)) {
    throw new Error("The launcher no longer begins with its settings alone");
  }
  return head;
}

/** The environment that the launcher hands to the windows of the server and the web client. */
function handedOver(setByThePlayer: Record<string, string>): Record<string, string | undefined> {
  const folder = mkdtempSync(join(tmpdir(), "launcher-"));
  try {
    const file = join(folder, "settings.bat");
    writeFileSync(file, `${settings()}\r\nset\r\n`);
    const { SystemRoot, PATH } = process.env;
    const { stdout } = spawnSync("cmd.exe", ["/d", "/c", file], { encoding: "utf8", env: { NODE_ENV: "test", SystemRoot, PATH, ...setByThePlayer } });
    return Object.fromEntries([...stdout.matchAll(/^(\w+)=(.*?)\r?$/gmu)].map(([, name, value]) => [name, value]));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** Where the server listens, and where the page that the launcher opens looks for it. */
function meeting(setByThePlayer: Record<string, string>) {
  const env = handedOver(setByThePlayer);
  return { listens: env.HTTP_PORT, asked: resolveServerUrl({ envUrl: env.NEXT_PUBLIC_MP_WS_URL, location: new URL(env.GAME_URL ?? "") }) };
}

describe.skipIf(!onWindows)(`start-domino-poker.bat${onWindows ? "" : " (skipped: there is no cmd here)"}`, () => {
  it("starts a page that looks for the server where it listens", () => {
    expect(meeting({})).toEqual({ listens: "4000", asked: "ws://127.0.0.1:4000/ws" });
    expect(meeting({ DOMINO_SERVER_PORT: "5831" })).toEqual({ listens: "5831", asked: "ws://127.0.0.1:5831/ws" });
    expect(meeting({ DOMINO_SERVER_PORT: "5831", DOMINO_HOST: "localhost", DOMINO_PORT: "3100" })).toEqual({ listens: "5831", asked: "ws://localhost:5831/ws" });
  });

  it("leaves an address that the player has set as it is", () => {
    const own = "ws://192.168.1.20:7000/ws";
    expect(meeting({ DOMINO_SERVER_PORT: "5831", NEXT_PUBLIC_MP_WS_URL: own }).asked).toBe(own);
  });

  it("names no address while the server has its usual port: the page finds it by itself, under whatever name it is opened", () => {
    expect(handedOver({}).NEXT_PUBLIC_MP_WS_URL).toBeUndefined();
  });
});
