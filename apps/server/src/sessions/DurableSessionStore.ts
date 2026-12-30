export interface DurableSessionRecord {
  readonly playerId: string;
  readonly reconnectToken: string;
  readonly displayId: string;
  /** When the session was last used, give or take a day (`SessionManager`). */
  readonly updatedAt: number;
}

export interface NewDurableSessionRecord extends Omit<DurableSessionRecord, "displayId"> {
  /** The first of these that nobody has becomes the session's number. */
  readonly displayIds: readonly string[];
  readonly createdAt: number;
}

export interface DurableSessionStore {
  getSession(playerId: string): Promise<DurableSessionRecord | undefined>;
  /** Returns the number given. `undefined`: nothing was made, for somebody was quicker with this player or with the number. */
  createSessionIfAbsent(record: NewDurableSessionRecord): Promise<string | undefined>;
  deleteSession(playerId: string): Promise<void>;
  /** Writes down that the sessions of these players are in use at `now`. Returns how many there are. */
  noteSessionsUsed(playerIds: readonly string[], now: number): Promise<number>;
  /** Deletes at most `limit` sessions last used at `lastUsed` or before. Returns how many. Several servers may do it at once. */
  deleteSessionsUnusedSince(lastUsed: number, limit: number): Promise<number>;
}
