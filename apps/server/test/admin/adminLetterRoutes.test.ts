import type { AddressInfo } from "node:net";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { AdminAuditService } from "../../src/admin/AdminAuditService.js";
import { createAdminLetterHandler } from "../../src/admin/adminLetterRoutes.js";
import { createHealthHttpServer } from "../../src/httpServer.js";
import { LetterStore } from "../../src/storage/LetterStore.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";

/** Reported talks in the admin's panel, over HTTP. */

const ORIGIN = "https://admin.example.com";
const NOW = 1_800_000_000_000;
const ADMIN_IP = "10.0.0.9";
const SIGNED_IN = { cookie: "admin_session=signed-in; admin_csrf=c", "x-csrf-token": "c" };
const SECRET = "My secret";
const REASON = "His secret";

describe("reports of letters in the admin's panel", () => {
  let storage: SqliteStorage;
  let letters: LetterStore;
  let server: ReturnType<typeof createHealthHttpServer>;
  /** What the audit log does instead of its work. */
  let instead: (() => never) | undefined;
  let logged: string[];
  const { error } = console;

  beforeEach(async () => {
    [instead, logged] = [undefined, []];
    console.error = (...line: unknown[]) => void logged.push(line.map(String).join(" "));
    storage = new SqliteStorage({ filename: ":memory:" });
    letters = new LetterStore(storage);
    for (const id of ["ann", "ben", "cid"]) await storage.createUser({ id, username: id, usernameNorm: id, passwordHash: "x", avatar: "avatar-01", createdAt: 1, updatedAt: 1 });
    const log = new AdminAuditService(storage, () => NOW);
    const audit = { record: async (entry: Parameters<AdminAuditService["record"]>[0]) => (instead === undefined ? log.record(entry) : instead()) };
    const adminAuth = { resolveSession: async (token: string) => (token === "signed-in" ? { tokenHash: "", createdAt: 1, lastUsedAt: 1, expiresAt: 1, ip: ADMIN_IP } : undefined), prolongSession: async () => false };
    server = createHealthHttpServer({ apiHandlers: [createAdminLetterHandler({ adminAuth, letters, audit, clock: () => NOW, webOrigins: [ORIGIN], dev: false })] });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  });
  afterEach(async () => {
    console.error = error;
    await new Promise((resolve) => server.close(resolve));
    storage.close();
    expect(logged).toEqual([]);
  });

  /** What was answered, or the refusal in short. */
  const admin = async (method: string, path: string, body?: unknown, headers: Record<string, string> = SIGNED_IN): Promise<unknown> => {
    const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/admin/letter-reports${path}`, { method, headers: { origin: ORIGIN, ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const answer = (await response.json()) as { readonly error?: string };
    return response.status === 200 ? answer : `${response.status} ${answer.error}`;
  };
  /** `who` reports a talk with the other one, and the id of the report is given. */
  const reported = async (who: string, other: string, at = NOW): Promise<string> => {
    const written = await letters.write({ from: other, to: who, as: "open", sentId: `${at}`, text: SECRET }, at);
    if (typeof written === "string") throw new Error(written);
    await letters.report({ userId: who, threadId: written.thread.id }, { reason: REASON }, at);
    return (await letters.listReports({ isClosed: false, limit: 1, offset: 0 }))[0]!.id;
  };
  const audit = async () => (await storage.listAdminAudit(9, 0)).map(({ action, targetType, targetId, summary, ip }) => ({ action, targetType, targetId, summary, ip }));
  const person = (id: string) => ({ id, name: id });

  it("are listed without a letter, the open ones or the closed ones, with the number of those that are open", async () => {
    const [first, second] = [await reported("ann", "ben"), await reported("cid", "ben", NOW + 1)];
    const row = { id: first, reporter: person("ann"), reported: person("ben"), reason: REASON, at: NOW, closedAt: null };
    const other = { ...row, id: second, reporter: person("cid"), at: NOW + 1 };
    expect(await admin("GET", "")).toEqual({ reports: [other, row], hasMore: false, open: 2 });
    expect(await admin("GET", "?state=open&limit=1")).toEqual({ reports: [other], hasMore: true, open: 2 });
    expect(await admin("GET", "?limit=1&offset=1")).toEqual({ reports: [row], hasMore: false, open: 2 });
    await admin("POST", `/${first}/close`, { reason: "Warned" });
    expect(await admin("GET", "?state=closed")).toEqual({ reports: [{ ...row, closedAt: NOW }], hasMore: false, open: 1 });
    expect(await admin("GET", "?state=open")).toEqual({ reports: [other], hasMore: false, open: 1 });
  });

  it("each reading of the letters is in the audit log first, without a word of them; the list alone is not", async () => {
    const id = await reported("ann", "ben");
    await admin("GET", "");
    expect(await audit()).toEqual([]);
    const whole = { id, reporter: person("ann"), reported: person("ben"), reason: REASON, at: NOW, closedAt: null, letters: [{ by: "reported", at: NOW, text: SECRET }] };
    expect(await admin("GET", `/${id}`)).toEqual(whole);
    expect(await audit()).toEqual([{ action: "letter_report.read", targetType: "letter_report", targetId: id, summary: "Read the letters in ann's report of ben", ip: ADMIN_IP }]);
    expect(await admin("GET", `/${id}`)).toEqual(whole);
    expect(await audit()).toHaveLength(2);
    expect(JSON.stringify(await storage.listAdminAudit(9, 0))).not.toContain("secret");

    instead = () => {
      throw new Error(SECRET);
    };
    expect(await admin("GET", `/${id}`)).toBe("500 internal_error");
    expect(logged.splice(0)).toEqual(["[admin] letters: Error"]);
  });

  it("are closed once, with what the admin says to it", async () => {
    const id = await reported("ann", "ben");
    for (const body of [{}, { reason: "  x  " }, { reason: "x".repeat(301) }, { reason: "Warned", closed: true }]) expect(await admin("POST", `/${id}/close`, body)).toBe("400 invalid_input");
    expect(await audit()).toEqual([]);
    expect(await admin("POST", `/${id}/close`, { reason: " Warned " })).toEqual({ isNew: true });
    expect(await admin("POST", `/${id}/close`, { reason: "Warned" })).toEqual({ isNew: false });
    expect(await audit()).toEqual([{ action: "letter_report.close", targetType: "letter_report", targetId: id, summary: "Closed ann's report of ben: Warned", ip: ADMIN_IP }]);
  });

  it("are there for the admin alone, and what is not there is not found", async () => {
    const id = await reported("ann", "ben");
    for (const headers of [{}, { cookie: "admin_session=of-yesterday" }]) for (const path of ["", `/${id}`]) expect(await admin("GET", path, undefined, headers)).toBe("401 unauthorized");
    expect(await admin("POST", `/${id}/close`, { reason: "Warned" }, {})).toBe("401 unauthorized");
    expect(await admin("POST", `/${id}/close`, { reason: "Warned" }, { cookie: SIGNED_IN.cookie })).toBe("403 csrf_failed");
    expect([await admin("GET", "/nothing"), await admin("POST", "/nothing/close", { reason: "Warned" })]).toEqual(["404 not_found", "404 not_found"]);
    expect([await letters.openReports(), await audit()]).toEqual([1, []]);
  });
});
