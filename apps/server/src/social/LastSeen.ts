import type { AuthStore } from "../auth/AuthStore.js";
import { failureKind } from "../cup/failureKind.js";

/** An account that comes again within this time is not written again. */
const SEEN_EVERY_MS = 5 * 60_000;
/** Of thousands who are written together, so many are at once: less than half the connections, for the games need them too. */
const AT_ONCE = 4;

export interface LastSeenOptions {
  readonly store: Pick<AuthStore, "seen">;
  readonly clock: () => number;
  readonly log: (line: string) => void;
}

/** Writes down when each account was last here. */
export class LastSeen {
  /** When each account was last written, the oldest first. Holds the last five minutes only. */
  private readonly written = new Map<string, number>();
  /** Done when everything is that `now` was given so far. */
  private last: Promise<void> = Promise.resolve();

  constructor(private readonly options: LastSeenOptions) {}

  /** At most once in five minutes, and nobody waits for it. */
  saw(userId: string): void {
    const now = this.options.clock();
    this.forgetBefore(now - SEEN_EVERY_MS);
    if (this.written.has(userId)) return;
    void this.write(userId, now);
  }

  /**
   * Written with this moment, however lately they were written before. Resolves when these and all who were given
   * before them are done; never rejects.
   */
  now(userIds: readonly string[]): Promise<void> {
    const now = this.options.clock();
    this.last = this.last.then(async () => {
      for (let from = 0; from < userIds.length; from += AT_ONCE) {
        await Promise.all(userIds.slice(from, from + AT_ONCE).map((userId) => this.write(userId, now)));
      }
    });
    return this.last;
  }

  private write(userId: string, now: number): Promise<void> {
    this.written.delete(userId);
    // Also when the write fails: a database in trouble is not asked again at every request.
    this.written.set(userId, now);
    return this.options.store.seen(userId, now).catch((error: unknown) => {
      this.options.log(`[social] when an account was last here was not kept (${failureKind(error)})`);
    });
  }

  private forgetBefore(limit: number): void {
    for (const [userId, at] of this.written) {
      if (at > limit) return;
      this.written.delete(userId);
    }
  }
}
