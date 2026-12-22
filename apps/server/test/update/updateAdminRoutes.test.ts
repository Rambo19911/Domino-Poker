import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import type { update } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { AdminAnalyticsService } from "../../src/admin/AdminAnalyticsService.js";
import { AdminAuditService } from "../../src/admin/AdminAuditService.js";
import { AdminAuthService } from "../../src/admin/AdminAuthService.js";
import { AdminPlayerGovernanceService } from "../../src/admin/AdminPlayerGovernanceService.js";
import { AdminPlayerService } from "../../src/admin/AdminPlayerService.js";
import { AdminPlayerWriteService } from "../../src/admin/AdminPlayerWriteService.js";
import { createAdminHandler } from "../../src/admin/adminRoutes.js";
import { BanService } from "../../src/admin/BanService.js";
import { ChatModerationService } from "../../src/admin/ChatModerationService.js";
import { AuthService } from "../../src/auth/AuthService.js";
import type { EmailSender } from "../../src/auth/EmailSender.js";
import { hashPassword } from "../../src/auth/passwords.js";
import { createHealthHttpServer } from "../../src/httpServer.js";
import { mountReleaseNotes } from "../../src/releaseNotes/mountReleaseNotes.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { adminUpdateSchema, type AdminUpdate } from "../../src/update/updateAdminView.js";
import { UpdateFiles } from "../../src/update/UpdateFiles.js";
import { UpdateService } from "../../src/update/UpdateService.js";
import { WalletService } from "../../src/wallet/WalletService.js";

/**
 * The admin's part of the update service over HTTP: the real admin routes and
 * sign-in, the real audit log, the real service beside a directory of its own.
 */

const PASSWORD = "correct-horse-battery";
const MIN = 60_000;
const NOW = Date.UTC(2026, 11, 21, 18, 0);
const NOTHING = { new: [], fixes: [], changes: [] };
const ACTIONS = ["force", "cancel", "rollback"] as const;

let lastCode: string | undefined;
const email: EmailSender = {
  sendPasswordReset: async () => undefined,
  sendContactMessage: async () => undefined,
  sendAdminLoginCode: async (_to, code) => void (lastCode = code),
  sendBanNotice: async () => undefined
};

let dir: string;
let releaseDir: string;
let storage: SqliteStorage;
let server: ReturnType<typeof createHealthHttpServer>;
let service: UpdateService;
let base: string;
let cup: boolean;
let auth: { readonly cookie: string; readonly "x-csrf-token": string };

const clock = (): number => NOW;

function put(name: string, value: unknown): void {
  writeFileSync(join(dir, name), JSON.stringify(value));
}
const read = (name: string): unknown => (readdirSync(dir).includes(name) ? JSON.parse(readFileSync(join(dir, name), "utf8")) : undefined);

const waits = (more: Partial<update.PendingRelease> = {}): void =>
  put("pending.json", { id: "p1", version: "8.4", emergency: false, builtAt: NOW - MIN, firstPendingAt: NOW, ...more });
const ended = (more: Partial<update.UpdateResult> = {}): void =>
  put("result.json", { version: "8.3", outcome: "applied", at: NOW - MIN, reason: null, commandId: null, previousVersion: "8.2", ...more });

function writeNotes(path: string, version: string, body: string): void {
  mkdirSync(dirname(join(releaseDir, path)), { recursive: true });
  writeFileSync(join(releaseDir, path), `---\nversion: ${version}\nbuilt: 2026-12-20\n---\n${body}`);
}

/** Starts the server; without `sleeping` it has a directory to share with the updater. */
async function serve({ sleeping = false } = {}): Promise<void> {
  const wallet = new WalletService({ coins: storage, clock });
  const audit = new AdminAuditService(storage, clock);
  const authService = new AuthService({ store: storage, clock, emailSender: email, appBaseUrl: "https://example.com" });
  service = new UpdateService({
    files: sleeping ? undefined : new UpdateFiles(dir, () => undefined),
    version: "8.3",
    times: { countdownMs: 10 * MIN, emergencyMs: 2 * MIN, nightHour: 4, timeZone: "Europe/Riga" },
    clock,
    activeHumans: () => 3,
    blackout: async () => cup,
    mailAdmin: undefined,
    log: () => undefined,
    startLoop: () => ({ kick: () => undefined, stop: async () => undefined })
  });
  await service.start();
  const routes = { webOrigins: ["http://localhost:3001"], clock, dev: true, trustProxy: true };
  const notes = mountReleaseNotes({ ...routes, storage, auth: authService, translator: undefined, releaseDir, log: () => undefined })!;
  server = createHealthHttpServer({
    apiHandlers: [
      createAdminHandler({
        ...routes,
        adminAuth: new AdminAuthService({ store: storage, passwordHash: await hashPassword(PASSWORD), email: "admin@example.com", emailSender: email, clock }),
        audit,
        players: new AdminPlayerService(storage, wallet),
        playerWrites: new AdminPlayerWriteService(storage, wallet, authService, audit, clock, () => undefined),
        bans: new BanService({ store: storage, audit, clock, emailSender: email, onUserBanned: () => undefined }),
        chatModeration: new ChatModerationService(storage, audit, clock),
        onAnnounce: () => true,
        analytics: new AdminAnalyticsService(storage, clock, { resolve: () => "LV" }),
        governance: new AdminPlayerGovernanceService(storage, wallet, audit, clock),
        leaderboardConfig: { minGames: 5, size: 10 },
        updates: { service, history: notes.history }
      }),
      notes.handler
    ]
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  auth = await signIn();
}

async function signIn(): Promise<typeof auth> {
  const post = (path: string, body: unknown, headers = {}): Promise<Response> =>
    fetch(`${base}${path}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  const cookieOf = (response: Response, name: string): string =>
    response.headers.getSetCookie().find((cookie) => cookie.startsWith(`${name}=`))!.split(";")[0]!;
  const login = await post("/admin/login", { password: PASSWORD });
  const verify = await post("/admin/verify", { code: lastCode }, { cookie: cookieOf(login, "admin_challenge") });
  expect(verify.status).toBe(200);
  const csrf = cookieOf(verify, "admin_csrf");
  return { cookie: `${cookieOf(verify, "admin_session")}; ${csrf}`, "x-csrf-token": csrf.split("=")[1]! };
}

const get = (headers: Record<string, string> = auth): Promise<Response> => fetch(`${base}/admin/update`, { headers });
const press = (action: string, headers: Record<string, string> = auth): Promise<Response> =>
  fetch(`${base}/admin/update/${action}`, { method: "POST", headers });
const answerOf = async (response: Response): Promise<unknown> => [response.status, await response.json()];

/** An answer with the page in it, held against the contract. */
async function page(response: Response): Promise<AdminUpdate> {
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  const body: unknown = await response.json();
  expect(adminUpdateSchema.parse(body)).toEqual(body);
  return body as AdminUpdate;
}

/** What the audit log has beside signing in. */
async function audited(): Promise<unknown[]> {
  const rows = await storage.listAdminAudit(50, 0);
  return rows
    .filter((row) => !row.action.startsWith("admin."))
    .map(({ action, targetType, targetId, summary, diff }) => ({ action, targetType, targetId, summary, diff }));
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "update-admin-"));
  releaseDir = mkdtempSync(join(tmpdir(), "update-admin-release-"));
  writeFileSync(join(releaseDir, "VERSION"), "8.3\n");
  storage = new SqliteStorage({ filename: ":memory:" });
  cup = false;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  await storage.close();
  for (const path of [dir, releaseDir]) rmSync(path, { recursive: true, force: true });
});

describe("GET /admin/update", () => {
  it("is the service's view with the history of releases", async () => {
    writeNotes("release-notes/8.2.md", "8.2", "## New\n- Two\n");
    writeNotes("release-notes/internal/8.2.md", "8.2", "## Changes\n- Hush\n");
    waits();
    ended();
    await serve();

    const { history, ...view } = await page(await get());

    expect(view).toEqual(service.view());
    expect(view).toMatchObject({ enabled: true, version: "8.3", phase: "quiet", pending: { version: "8.4" }, activeHumans: 3, previousVersion: "8.2" });
    expect(history).toEqual([
      { version: "8.3", appliedAt: NOW, appliedWith: null, players: NOTHING, internal: NOTHING },
      {
        version: "8.2",
        appliedAt: Date.UTC(2026, 11, 20, 12),
        appliedWith: null,
        players: { ...NOTHING, new: ["Two"] },
        internal: { ...NOTHING, changes: ["Hush"] }
      }
    ]);
  });

  it("keeps the internal notes from the public page", async () => {
    writeNotes("release-notes/8.3.md", "8.3", "## New\n- Three\n");
    writeNotes("release-notes/internal/8.3.md", "8.3", "## Changes\n- Hush\n");
    await serve();

    const response = await fetch(`${base}/update/notes?lang=lv`);
    const text = await response.text();

    expect(response.status).toBe(200);
    expect(text).toContain("Three");
    expect(text).not.toContain("Hush");
    expect(await (await get()).text()).toContain("Hush");
  });

  it("without UPDATE_DIR it still answers, and says that the service is off", async () => {
    waits();
    await serve({ sleeping: true });

    expect(await page(await get())).toMatchObject({ enabled: false, version: "8.3", phase: "idle", pending: null, history: [{ version: "8.3" }] });
    for (const action of ACTIONS) {
      expect(await answerOf(await press(action))).toEqual([409, { error: "update_off" }]);
    }
    expect(await audited()).toEqual([]);
  });

  it("is for a signed-in admin only", async () => {
    await serve();
    // Reading changes nothing, so it needs no CSRF token.
    expect((await get({ cookie: auth.cookie })).status).toBe(200);
    expect(await answerOf(await get({}))).toEqual([401, { error: "unauthorized" }]);
    expect(await answerOf(await get({ cookie: "admin_session=made-up" }))).toEqual([401, { error: "unauthorized" }]);
  });
});

describe("POST /admin/update/*", () => {
  it.each(ACTIONS)("%s needs an admin and the CSRF token, and without them does nothing", async (action) => {
    waits();
    ended();
    await serve();
    const before = service.view();

    expect(await answerOf(await press(action, { "x-csrf-token": auth["x-csrf-token"] }))).toEqual([401, { error: "unauthorized" }]);
    expect(await answerOf(await press(action, { cookie: auth.cookie }))).toEqual([403, { error: "csrf_failed" }]);
    expect(await answerOf(await press(action, { ...auth, "x-csrf-token": "another" }))).toEqual([403, { error: "csrf_failed" }]);

    expect(service.view()).toEqual(before);
    expect(await audited()).toEqual([]);
  });

  it("force starts the short countdown, over a cup too, and answers with the new state", async () => {
    waits();
    cup = true;
    await serve();
    expect(service.view().phase).toBe("blocked");

    expect(await page(await press("force"))).toMatchObject({ phase: "countdown", forced: true, deadline: NOW + 2 * MIN });

    expect(await audited()).toEqual([
      {
        action: "update.force",
        targetType: "release",
        targetId: "8.4",
        summary: "Asked for 8.4 to be installed now",
        diff: { running: "8.3", phase: "blocked", activeHumans: 3 }
      }
    ]);
  });

  it("cancel leaves the updater the command, and the page shows it as not carried out", async () => {
    waits();
    await serve();

    expect(await page(await press("cancel"))).toMatchObject({ phase: "quiet", pending: { version: "8.4" }, command: { kind: "cancel", at: NOW } });

    expect(read("command.json")).toMatchObject({ kind: "cancel", at: NOW });
    expect(await audited()).toMatchObject([{ action: "update.cancel", targetId: "8.4", summary: "Asked the updater to drop the waiting release 8.4" }]);
  });

  it("rollback names the release it goes to", async () => {
    ended();
    await serve();

    expect(await page(await press("rollback"))).toMatchObject({ phase: "idle", command: { kind: "rollback" } });

    expect(await audited()).toMatchObject([
      { action: "update.rollback", targetId: "8.2", summary: "Asked the updater to go back from 8.3 to 8.2", diff: { running: "8.3", phase: "idle" } }
    ]);
  });

  it("with nothing to act on it is a conflict, not a failure, and leaves no trace", async () => {
    ended({ previousVersion: null });
    await serve();

    expect(await answerOf(await press("force"))).toEqual([409, { error: "nothing_waiting" }]);
    expect(await answerOf(await press("cancel"))).toEqual([409, { error: "nothing_waiting" }]);
    expect(await answerOf(await press("rollback"))).toEqual([409, { error: "no_previous_release" }]);

    expect(read("command.json")).toBeUndefined();
    expect(await audited()).toEqual([]);
  });

  it("knows no other action, and no other method", async () => {
    await serve();
    expect((await press("install")).status).toBe(404);
    expect((await press("force/now")).status).toBe(404);
    expect((await fetch(`${base}/admin/update/force`, { headers: auth })).status).toBe(404);
    expect((await fetch(`${base}/admin/update`, { method: "POST", headers: auth })).status).toBe(404);
  });
});
