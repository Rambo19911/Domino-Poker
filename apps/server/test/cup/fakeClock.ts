import type { Clock, TurnTimerScheduler } from "../../src/timers/TurnTimerScheduler.js";

interface Pending {
  readonly fireAt: number;
  /** Order of scheduling: two timers due at the same instant fire in the order they were set. */
  readonly order: number;
  readonly run: () => void;
}

/**
 * A clock that moves only when a test moves it, with as many timers as the code
 * under test asks for. Each scheduler holds one pending timer, like the real
 * `SystemTurnTimerScheduler`; a table needs two (move clock and pacing) and a
 * stage needs two per table.
 *
 * A timer that fires sees the clock at its own `fireAt`, not at the instant the
 * test advanced to, so code that reads the clock in a callback behaves as it
 * would with real timers that fire on time.
 */
export class FakeClock {
  private current: number;
  private order = 0;
  private readonly pending = new Map<object, Pending>();

  constructor(startAt = 1_000_000) {
    this.current = startAt;
  }

  readonly now: Clock = () => this.current;

  readonly createScheduler = (): TurnTimerScheduler => {
    const owner = {};
    return {
      schedule: (fireAt, run) => {
        this.pending.set(owner, { fireAt, order: (this.order += 1), run });
      },
      cancel: () => {
        this.pending.delete(owner);
      }
    };
  };

  /** Moves the clock forward by `ms`, firing every timer that falls due on the way, in order. */
  advance(ms: number): void {
    const target = this.current + ms;
    for (let next = this.nextDue(target); next !== undefined; next = this.nextDue(target)) {
      this.fire(next);
    }
    this.current = target;
  }

  /**
   * Fires timers one at a time until `done()` holds. Throws if nothing is left to
   * fire, or after `limit` timers: a table that never finishes must fail a test,
   * not hang it.
   */
  runUntil(done: () => boolean, limit = 100_000): void {
    for (let fired = 0; !done(); fired += 1) {
      const next = this.nextDue(Number.POSITIVE_INFINITY);
      if (next === undefined) {
        throw new Error("FakeClock.runUntil: no timer is pending and the condition does not hold.");
      }
      if (fired >= limit) {
        throw new Error(`FakeClock.runUntil: the condition did not hold after ${limit} timers.`);
      }
      this.fire(next);
    }
  }

  pendingTimers(): number {
    return this.pending.size;
  }

  /** Every pending timer is lost and never fires, as when a callback was dropped: what waited for it is stuck. */
  loseTimers(): void {
    this.pending.clear();
  }

  /** When the earliest pending timer is due, if any. */
  nextFireAt(): number | undefined {
    return this.nextDue(Number.POSITIVE_INFINITY)?.[1].fireAt;
  }

  private nextDue(target: number): readonly [object, Pending] | undefined {
    let best: readonly [object, Pending] | undefined;
    for (const entry of this.pending) {
      const timer = entry[1];
      if (timer.fireAt > target) continue;
      if (best === undefined || timer.fireAt < best[1].fireAt || (timer.fireAt === best[1].fireAt && timer.order < best[1].order)) {
        best = entry;
      }
    }
    return best;
  }

  private fire([owner, timer]: readonly [object, Pending]): void {
    this.pending.delete(owner);
    this.current = Math.max(this.current, timer.fireAt);
    timer.run();
  }
}
