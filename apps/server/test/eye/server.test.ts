import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { PROTOCOL_VERSION } from "@domino-poker/shared";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { WebSocket } from "ws";

/** The server itself, as `index.ts` puts it together: it asks the teams who has Crystal Eye, and tells only its owner. */

const directory = mkdtempSync(join(tmpdir(), "eye-server-"));
const file = join(directory, "game.sqlite");
const home = process.cwd();
const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);
let address = "";

beforeAll(async () => {
  for (const method of ["log", "warn", "error"] as const) vi.spyOn(console, method).mockImplementation(() => undefined);
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address() as AddressInfo;
  probe.close();
  await once(probe, "close");
  address = `127.0.0.1:${port}`;
  // Not where a `.env` of this computer may lie.
  process.chdir(directory);
  Object.assign(process.env, { DATABASE_URL: file, SERVER_HOST: "127.0.0.1", SERVER_PORT: String(port), CUP_MODE: "off", CLASSIC_MODE: "off", NODE_ENV: "test" });
  await import("../../src/index.js");
  await vi.waitFor(async () => expect((await fetch(`http://${address}/health`)).ok).toBe(true), 20_000);
}, 60_000);

afterAll(async () => {
  process.emit("SIGTERM");
  await vi.waitFor(() => expect(exit).toHaveBeenCalled(), 20_000);
  process.chdir(home);
  rmSync(directory, { recursive: true, force: true });
}, 30_000);

type Told = { readonly type: string; readonly roomId?: string; readonly room?: { readonly id: string } };

/** A page of a new account. */
async function page(username: string) {
  const answer = await fetch(`http://${address}/auth/register`, { method: "POST", body: JSON.stringify({ username, password: "eye-test-1", email: `${username}@example.test` }) });
  const { token } = (await answer.json()) as { token: string };
  const socket = new WebSocket(`ws://${address}/ws`);
  const frames: string[] = [];
  socket.on("message", (data) => void frames.push(String(data)));
  await once(socket, "open");
  const say = (message: object): void => socket.send(JSON.stringify(message));
  const told = (type: string): Promise<Told> =>
    vi.waitFor(() => {
      const frame = frames.map((one) => JSON.parse(one) as Told).find((one) => one.type === type);
      if (frame === undefined) throw new Error(`${username} was not sent ${type}: ${frames.join(" ").slice(0, 1500)}`);
      return frame;
    }, 10_000);
  say({ type: "HELLO", protocolVersion: PROTOCOL_VERSION, clientBuild: "test", clientId: username, authToken: token });
  await told("WELCOME");
  return { say, told, frames };
}

it("a member of a team with the last level of the crystal plays with the Eye in a room, and the others are not told", async () => {
  const [ann, dan] = [await page("ann-of-the-owls"), await page("dan-of-no-team")];
  const db = new DatabaseSync(file);
  db.exec(`INSERT INTO teams (id, name, name_key, tag, tag_key, crest, leader_id, invite_code, level, closed_through, created_at)
    SELECT 'owls', 'Owls', 'owls', 'OWL', 'owl', '3-7-12-4-11-2-v1', id, 'code', 30, '2026-01-01', 1 FROM users WHERE username = 'ann-of-the-owls'`);
  db.exec(`INSERT INTO team_members (user_id, team_id, joined_at) SELECT leader_id, id, 1 FROM teams`);
  db.close();

  ann.say({ type: "CREATE_ROOM", numberOfRounds: 3 });
  const { room } = await ann.told("ROOM_CREATED");
  dan.say({ type: "JOIN_ROOM", roomId: room!.id, seatIndex: 1 });
  await dan.told("ROOM_JOINED");
  ann.say({ type: "FILL_SEATS_WITH_BOTS" });
  ann.say({ type: "START_GAME" });

  expect(await ann.told("STATE_SNAPSHOT")).toMatchObject({ snapshot: { ownEye: "waiting" } });
  await dan.told("STATE_SNAPSHOT");
  expect(dan.frames.join("")).not.toMatch(/eye/iu);
});
