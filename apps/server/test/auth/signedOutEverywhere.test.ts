import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { PROTOCOL_VERSION } from "@domino-poker/shared";
import { afterAll, beforeAll, describe, expect, it, vi, type MockInstance } from "vitest";
import { WebSocket } from "ws";

import { hashPassword } from "../../src/auth/passwords.js";
import { createTestSchema, postgresUrl } from "../cup/pgSchema.js";

/**
 * The server itself, as `index.ts` puts it together: whatever takes all tokens of an account away also ends what is open
 * with them, on every server of the database.
 */

const PASSWORD = "known-to-somebody-else-1";
const ADMIN_PASSWORD = "of-the-admin-1";

const onSqlite = async () => ({ url: "game.sqlite", servers: 1, drop: async () => undefined });
const onPostgres = async () => {
  const { url, drop } = await createTestSchema("signed_out");
  return { url, servers: 2, drop };
};

describe.each([
  { name: "one server on SQLite", open: onSqlite, available: true },
  { name: "two servers on one PostgreSQL", open: onPostgres, available: postgresUrl !== undefined && postgresUrl !== "" }
])("an account somebody else is in as well, with an open page: $name", ({ open, available }) => {
  describe.runIf(available)("the page is out of it", () => {
    const home = process.cwd();
    const directory = mkdtempSync(join(tmpdir(), "signed-out-"));
    const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);
    /** The addresses of the servers. */
    let servers: readonly string[] = [];
    let printed: MockInstance<typeof console.log>;
    let drop: () => Promise<void>;
    let admin: Awaited<ReturnType<typeof adminSignsIn>>;

    beforeAll(async () => {
      printed = vi.spyOn(console, "log").mockImplementation(() => undefined);
      for (const method of ["warn", "error"] as const) vi.spyOn(console, method).mockImplementation(() => undefined);
      const database = await open();
      drop = database.drop;
      // Not where a `.env` of this computer may lie.
      process.chdir(directory);
      const settings = { DATABASE_URL: database.url, SERVER_HOST: "127.0.0.1", CUP_MODE: "off", CLASSIC_MODE: "off", NODE_ENV: "test", TRUST_PROXY: "true" };
      Object.assign(process.env, settings, { ADMIN_PASSWORD_HASH: await hashPassword(ADMIN_PASSWORD), ADMIN_EMAIL: "admin@example.test" });
      for (let nth = 0; nth < database.servers; nth += 1) servers = [...servers, await startServer()];
      admin = await adminSignsIn();
    }, 120_000);

    afterAll(async () => {
      process.emit("SIGTERM");
      await vi.waitFor(() => expect(exit).toHaveBeenCalledTimes(servers.length), 20_000);
      exit.mockClear();
      await drop();
      process.chdir(home);
      rmSync(directory, { recursive: true, force: true });
    }, 30_000);

    /** One more process, as far as the code can tell: nothing of the ones before is known to it. */
    async function startServer(): Promise<string> {
      const probe = createServer().listen(0, "127.0.0.1");
      await once(probe, "listening");
      const { port } = probe.address() as AddressInfo;
      probe.close();
      await once(probe, "close");
      process.env.SERVER_PORT = String(port);
      vi.resetModules();
      await import("../../src/index.js");
      const address = `127.0.0.1:${port}`;
      await vi.waitFor(async () => expect((await fetch(`http://${address}/health`)).ok).toBe(true), 20_000);
      return address;
    }

    /** Asks the first server. Everybody comes from an address of their own. */
    const ask = (path: string, body?: object, { method = "POST", headers = {} }: { method?: string; headers?: Record<string, string> } = {}): Promise<Response> =>
      fetch(`http://${servers[0]}${path}`, { method, headers: { "x-forwarded-for": randomUUID(), ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

    /** What the server would have sent by mail. */
    const mailed = (words: RegExp): Promise<string> =>
      vi.waitFor(() => {
        const found = printed.mock.calls.flatMap(([line]) => words.exec(String(line))?.[1] ?? []).at(-1);
        if (found === undefined) throw new Error(`No mail with ${words}`);
        return found;
      }, 10_000);

    async function adminSignsIn() {
      const cookiesOf = (answer: Response): string => answer.headers.getSetCookie().map((cookie) => cookie.split(";")[0]!).join("; ");
      const first = cookiesOf(await ask("/admin/login", { password: ADMIN_PASSWORD }));
      const verified = await ask("/admin/verify", { code: await mailed(/admin login code for [^:]+: (\d{6})/u) }, { headers: { cookie: first } });
      const { csrf } = (await verified.json()) as { csrf: string };
      const headers = { cookie: cookiesOf(verified), "x-csrf-token": csrf };
      return (path: string, body?: object, method?: string) => ask(path, body, { headers, ...(method === undefined ? {} : { method }) });
    }

    /** Somebody signs in with the password and leaves a page open, on the last server. */
    async function page(username: string) {
      const { token } = (await (await ask("/auth/login", { username, password: PASSWORD })).json()) as { token: string };
      const line = async (path: string) => {
        const socket = new WebSocket(`ws://${servers.at(-1)}${path}`);
        const told: { readonly type: string; readonly code?: string; readonly message?: string; readonly username?: string }[] = [];
        const its = { told, closedWith: undefined as number | undefined };
        socket.on("message", (data) => void told.push(JSON.parse(String(data))));
        socket.on("close", (code) => (its.closedWith = code));
        await once(socket, "open");
        socket.send(JSON.stringify({ type: "HELLO", protocolVersion: PROTOCOL_VERSION, clientBuild: "test", clientId: randomUUID(), authToken: token }));
        await vi.waitFor(() => expect(told).toContainEqual(expect.objectContaining({ type: "WELCOME", username })), 10_000);
        return its;
      };
      return { token, game: await line("/ws"), social: await line("/ws/social") };
    }

    const signsUp = async (username: string): Promise<{ readonly id: string; readonly username: string; readonly email: string }> => {
      const email = `${username}@example.test`;
      const { user } = (await (await ask("/auth/register", { username, email, password: PASSWORD })).json()) as { user: { id: string } };
      return { id: user.id, username, email };
    };
    type Account = Awaited<ReturnType<typeof signsUp>>;

    const setsNewPassword = async ({ email }: Account): Promise<Response> => {
      await ask("/auth/forgot-password", { email, locale: "en" });
      return ask("/auth/reset-password", { token: await mailed(new RegExp(`password reset .* for ${email}: .*#reset=(\\S+)`, "u")), password: "known-to-nobody-else-2" });
    };

    const ENDED = { code: "SESSION_ENDED", message: "Your session has ended. Log in again." };
    it.each([
      { what: "its owner sets a new password", username: "Olive", act: setsNewPassword, why: ENDED },
      { what: "the admin forces a new password", username: "Frida", act: ({ id }: Account) => admin(`/admin/players/${id}/reset-password`, {}), why: ENDED },
      { what: "it is banned", username: "Barry", act: ({ id }: Account) => admin(`/admin/players/${id}/ban`, { reason: "test", kind: "permanent" }), why: { code: "FORBIDDEN", message: "Your account has been banned." } },
      { what: "it is deleted", username: "Delia", act: ({ id }: Account) => admin(`/admin/players/${id}`, undefined, "DELETE"), why: { code: "FORBIDDEN", message: "Your account has been deleted." } }
    ])("when $what", async ({ username, act, why }) => {
      const account = await signsUp(username);
      const bystander = await signsUp(`${username}Friend`);
      const [stranger, other] = [await page(account.username), await page(bystander.username)];

      expect((await act(account)).status).toBe(200);

      await vi.waitFor(() => expect([stranger.game.closedWith, stranger.social.closedWith]).toEqual([4004, 4004]), 5_000);
      expect(stranger.game.told.at(-1)).toEqual({ type: "ERROR", ...why });
      expect((await ask("/auth/me", undefined, { method: "GET", headers: { authorization: `Bearer ${stranger.token}` } })).status).toBe(401);
      expect([other.game.closedWith, other.social.closedWith]).toEqual([undefined, undefined]);
    }, 60_000);
  });
});
