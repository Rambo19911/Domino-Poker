import { describe, expect, it } from "vitest";

import { DisplayIdRegistry } from "../../src/identity/DisplayIdRegistry.js";
import type {
  DurableSessionRecord,
  DurableSessionStore,
  NewDurableSessionRecord
} from "../../src/sessions/DurableSessionStore.js";
import { SessionManager } from "../../src/sessions/SessionManager.js";

class FakeDurableSessionStore implements DurableSessionStore {
  readonly sessions = new Map<string, DurableSessionRecord>();
  readonly displayIds = new Set<string>();

  async getSession(playerId: string): Promise<DurableSessionRecord | undefined> {
    return this.sessions.get(playerId);
  }

  async createSessionIfAbsent({ displayIds, ...record }: NewDurableSessionRecord): Promise<string | undefined> {
    const displayId = displayIds.find((number) => !this.displayIds.has(number));
    if (displayId === undefined || this.sessions.has(record.playerId)) return undefined;
    this.sessions.set(record.playerId, { ...record, displayId });
    this.displayIds.add(displayId);
    return displayId;
  }

  async deleteSession(playerId: string): Promise<void> {
    const record = this.sessions.get(playerId);
    if (record) {
      this.displayIds.delete(record.displayId);
    }
    this.sessions.delete(playerId);
  }

  async noteSessionsUsed(playerIds: readonly string[], now: number): Promise<number> {
    const there = playerIds.flatMap((playerId) => this.sessions.get(playerId) ?? []);
    for (const record of there) this.sessions.set(record.playerId, { ...record, updatedAt: now });
    return there.length;
  }

  async deleteSessionsUnusedSince(lastUsed: number, limit: number): Promise<number> {
    const unused = [...this.sessions.values()].filter(({ updatedAt }) => updatedAt <= lastUsed).slice(0, limit);
    for (const { playerId } of unused) await this.deleteSession(playerId);
    return unused.length;
  }
}

function buildManager() {
  let sessionSeq = 0;
  let tokenSeq = 0;
  return new SessionManager({
    displayIds: new DisplayIdRegistry(),
    createSessionId: () => `session-${(sessionSeq += 1)}`,
    createReconnectToken: () => `token-${(tokenSeq += 1)}`
  });
}

describe("SessionManager (9.1)", () => {
  it("registers a fresh client with a new token and stable displayId", () => {
    const sessions = buildManager();
    const result = sessions.register("conn-1", "client-A");

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.isReconnect).toBe(false);
    expect(result.replacedConnectionId).toBeUndefined();
    expect(result.identity.playerId).toBe("client-A");
    expect(result.identity.reconnectToken).toBe("token-1");
    expect(result.identity.displayId).toMatch(/^#\d{5}$/);
    expect(sessions.onlineCount()).toBe(1);
  });

  it("attaches an authenticated userId so getUserId resolves it (stats + rank badge)", () => {
    const sessions = buildManager();
    const result = sessions.register("conn-1", "client-A");
    expect(result.ok).toBe(true);
    // Identity is bound PRE-auth, so getUserId is undefined until HELLO attaches it.
    expect(sessions.getUserId("client-A")).toBeUndefined();
    sessions.attachUserId("conn-1", "user-1");
    expect(sessions.getUserId("client-A")).toBe("user-1");
  });

  it("attachUserId on an unknown connection is a no-op (no stale write)", () => {
    const sessions = buildManager();
    sessions.register("conn-1", "client-A");
    sessions.attachUserId("conn-unknown", "user-X");
    expect(sessions.getUserId("client-A")).toBeUndefined();
  });

  it("treats a reconnect with the matching token as the same session (stable token + displayId)", () => {
    const sessions = buildManager();
    const first = sessions.register("conn-1", "client-A");
    if (!first.ok) throw new Error("expected ok");
    const displayId = first.identity.displayId;

    // Atvienojas, tad reconnect ar to pašu token.
    sessions.unregister("conn-1");
    const again = sessions.register("conn-2", "client-A", "token-1");

    expect(again.ok).toBe(true);
    if (!again.ok) return;
    expect(again.isReconnect).toBe(true);
    expect(again.identity.reconnectToken).toBe("token-1"); // stabils
    expect(again.identity.displayId).toBe(displayId); // stabils
    expect(again.replacedConnectionId).toBeUndefined(); // vecais jau atvienojies
  });

  it("rejects a reconnect whose token does not match the known clientId", () => {
    const sessions = buildManager();
    sessions.register("conn-1", "client-A"); // token-1
    sessions.unregister("conn-1");

    const forged = sessions.register("conn-2", "client-A", "token-WRONG");
    expect(forged.ok).toBe(false);
    if (forged.ok) return;
    expect(forged.reason).toBe("token_mismatch");
  });

  it("rejects a known clientId that provides no token", () => {
    const sessions = buildManager();
    sessions.register("conn-1", "client-A");
    sessions.unregister("conn-1");

    const noToken = sessions.register("conn-2", "client-A");
    expect(noToken.ok).toBe(false);
  });

  it("enforces a single active socket — a new connection replaces the old", () => {
    const sessions = buildManager();
    sessions.register("conn-1", "client-A"); // token-1
    const second = sessions.register("conn-2", "client-A", "token-1");

    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.replacedConnectionId).toBe("conn-1");
    expect(sessions.isActiveConnection("conn-1")).toBe(false); // aizstāts
    expect(sessions.isActiveConnection("conn-2")).toBe(true);
    expect(sessions.onlineCount()).toBe(1); // viens spēlētājs, viens aktīvs socket
  });

  it("keeps the durable token after disconnect but drops it on release", () => {
    const sessions = buildManager();
    sessions.register("conn-1", "client-A"); // token-1
    sessions.unregister("conn-1");
    expect(sessions.onlineCount()).toBe(0);

    // Pēc release tas pats clientId saņem svaigu sesiju (jaunu token).
    sessions.release("client-A");
    const fresh = sessions.register("conn-2", "client-A");
    expect(fresh.ok).toBe(true);
    if (!fresh.ok) return;
    expect(fresh.isReconnect).toBe(false);
    expect(fresh.identity.reconnectToken).toBe("token-2");
  });

  it("unregistering a replaced (old) connection is a no-op", () => {
    const sessions = buildManager();
    sessions.register("conn-1", "client-A");
    sessions.register("conn-2", "client-A", "token-1"); // replaces conn-1
    expect(sessions.unregister("conn-1")).toBeUndefined(); // jau aizstāts
    expect(sessions.isActiveConnection("conn-2")).toBe(true); // jaunais paliek aktīvs
  });

  it("tracks ownership and online count across players", () => {
    const sessions = buildManager();
    sessions.register("conn-1", "client-A");
    sessions.register("conn-2", "client-B");
    expect(sessions.onlineCount()).toBe(2);
    expect(sessions.ownsPlayer("conn-1", "client-A")).toBe(true);
    expect(sessions.ownsPlayer("conn-1", "client-B")).toBe(false);
    expect(sessions.hasActiveConnection("client-B")).toBe(true);

    sessions.unregister("conn-2");
    expect(sessions.hasActiveConnection("client-B")).toBe(false);
    expect(sessions.onlineCount()).toBe(1);
  });

  it("restores durable sessions from a shared store across manager instances", async () => {
    const store = new FakeDurableSessionStore();
    const first = new SessionManager({
      displayIds: new DisplayIdRegistry(),
      durableStore: store,
      createSessionId: () => "session-a",
      createReconnectToken: () => "token-1",
      clock: () => 1000
    });
    const created = await first.registerAsync("conn-1", "client-A");
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const second = new SessionManager({
      displayIds: new DisplayIdRegistry(),
      durableStore: store,
      createSessionId: () => "session-b",
      createReconnectToken: () => "token-ignored",
      clock: () => 2000
    });
    const restored = await second.registerAsync("conn-2", "client-A", "token-1");

    expect(restored.ok).toBe(true);
    if (!restored.ok) return;
    expect(restored.isReconnect).toBe(true);
    expect(restored.identity.reconnectToken).toBe("token-1");
    expect(restored.identity.displayId).toBe(created.identity.displayId);
  });

  it.each([
    { where: "the shared store", durableStore: new FakeDurableSessionStore(), kept: false },
    { where: "memory", durableStore: undefined, kept: true }
  ])("with the numbers in $where, that of somebody who is gone is held here: $kept", async ({ durableStore, kept }) => {
    const displayIds = new DisplayIdRegistry();
    const sessions = new SessionManager({ displayIds, ...(durableStore ? { durableStore } : {}) });
    const here = await sessions.registerAsync("conn-1", "client-A");
    if (!here.ok) throw new Error("expected ok");
    expect(displayIds.get("client-A")).toBe(here.identity.displayId);

    sessions.unregister("conn-1");
    expect(displayIds.has("client-A")).toBe(kept);
    const back = await sessions.registerAsync("conn-2", "client-A", here.identity.reconnectToken);
    expect(back.ok && back.identity.displayId).toBe(here.identity.displayId);
    expect(displayIds.get("client-A")).toBe(here.identity.displayId);
  });

  it("rejects a cross-instance reconnect with the wrong durable token", async () => {
    const store = new FakeDurableSessionStore();
    const first = new SessionManager({
      displayIds: new DisplayIdRegistry(),
      durableStore: store,
      createSessionId: () => "session-a",
      createReconnectToken: () => "token-1",
      clock: () => 1000
    });
    await first.registerAsync("conn-1", "client-A");

    const second = new SessionManager({
      displayIds: new DisplayIdRegistry(),
      durableStore: store,
      createSessionId: () => "session-b",
      createReconnectToken: () => "token-2",
      clock: () => 2000
    });

    await expect(second.registerAsync("conn-2", "client-A", "wrong")).resolves.toEqual({
      ok: false,
      reason: "token_mismatch"
    });
  });

  it("drops a durable session from the shared store on release", async () => {
    const store = new FakeDurableSessionStore();
    const sessions = new SessionManager({
      displayIds: new DisplayIdRegistry(),
      durableStore: store,
      createSessionId: () => "session-a",
      createReconnectToken: () => "token-1",
      clock: () => 1000
    });

    await sessions.registerAsync("conn-1", "client-A");
    await sessions.release("client-A");

    expect(await store.getSession("client-A")).toBeUndefined();
  });
});
