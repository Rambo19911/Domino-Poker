import { createTokenBucket, takeToken, type TokenBucket } from "../net/tokenBucket.js";
import type { Clock } from "../timers/TurnTimerScheduler.js";

export interface Pace {
  /** So many messages one after another ... */
  readonly burst?: number | undefined;
  /** ... and then one in so long. */
  readonly refillMs?: number | undefined;
}

/** With so many writers those who have paused long enough are forgotten: they may write as if they never had. */
const MANY = 10_000;

/** Holds each writer to one pace, by their account. Without a word about it, to the pace of the lobby's chat, which is that of a team's too. */
export class WritingPace {
  private readonly buckets = new Map<string, TokenBucket>();
  private readonly burst: number;
  private readonly refillMs: number;

  constructor(private readonly clock: Clock, { burst = 5, refillMs = 2_000 }: Pace = {}) {
    this.burst = Math.max(1, burst);
    this.refillMs = Math.max(1, refillMs);
  }

  /** Whether they may write now. If so, it counts. */
  check(writer: string): boolean {
    const now = this.clock();
    if (this.buckets.size > MANY) this.forgetRested(now);
    const bucket = this.buckets.get(writer) ?? createTokenBucket(this.burst, now);
    this.buckets.set(writer, bucket);
    return takeToken(bucket, now, this.burst, this.refillMs);
  }

  forget(writer: string): void {
    this.buckets.delete(writer);
  }

  private forgetRested(now: number): void {
    for (const [writer, { updatedAt }] of this.buckets) if (now - updatedAt >= this.burst * this.refillMs) this.buckets.delete(writer);
  }
}
