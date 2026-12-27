import type { AuthStore } from "../auth/AuthStore.js";
import { failureKind } from "../cup/failureKind.js";

/** An account that comes again within this time is not written again. */
const SEEN_EVERY_MS = 5 * 60_000;

export interface LastSeenOptions {
  readonly store: Pick<AuthStore, "seen">;
  readonly clock: () => number;
  readonly log: (line: string) => void;
}

/** Writes down when each account was last here: at most once in five minutes, and nobody waits for it. */
export class LastSeen {
  /** When each account was last written, the oldest first. Holds the last five minutes only. */
  private readonly written = new Map<string, number>();

  constructor(private readonly options: LastSeenOptions) {}

  saw(userId: string): void {
    const now = this.options.clock();
    this.forgetBefore(now - SEEN_EVERY_MS);
    if (this.written.has(userId)) return;
    // Also when the write fails: a database in trouble is not asked again at every request.
    this.written.set(userId, now);
    this.options.store.seen(userId, now).catch((error: unknown) => {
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
