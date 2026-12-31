import type { DurableSessionRecord, DurableSessionStore, NewDurableSessionRecord } from "../../src/sessions/DurableSessionStore.js";

/** The table of sessions that PostgreSQL holds, in memory. */
export class FakeDurableSessionStore implements DurableSessionStore {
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
    if (record) this.displayIds.delete(record.displayId);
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
