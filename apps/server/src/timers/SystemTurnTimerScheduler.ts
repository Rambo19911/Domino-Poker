import type { Clock, TurnTimerScheduler } from "./TurnTimerScheduler.js";

type TimerHandle = ReturnType<typeof setTimeout>;

export interface SystemTurnTimerSchedulerOptions {
  /** Laika avots (noklusējums `Date.now`); jāsakrīt ar dzinēja pulksteni. */
  readonly clock?: Clock;
  /** Injicējams `setTimeout` (testiem); noklusējums īstais. */
  readonly setTimeoutFn?: (run: () => void, delayMs: number) => TimerHandle;
  readonly clearTimeoutFn?: (handle: TimerHandle) => void;
}

/**
 * Īstais (`setTimeout`) `TurnTimerScheduler` Fāzei 7. Tā kā istabā vienlaikus var
 * būt tikai viens aktīvs turns, pietiek ar vienu gaidošo timeri: `schedule`
 * aizstāj iepriekšējo, `cancel` to notīra. `fireAt` ir absolūts laiks (dzinēja
 * pulksteņa domēnā), tāpēc aizkavi rēķina kā `fireAt - clock()`.
 */
export class SystemTurnTimerScheduler implements TurnTimerScheduler {
  private readonly clock: Clock;
  private readonly setTimeoutFn: (run: () => void, delayMs: number) => TimerHandle;
  private readonly clearTimeoutFn: (handle: TimerHandle) => void;
  private handle: TimerHandle | undefined;

  constructor(options: SystemTurnTimerSchedulerOptions = {}) {
    this.clock = options.clock ?? (() => Date.now());
    this.setTimeoutFn = options.setTimeoutFn ?? ((run, delayMs) => setTimeout(run, delayMs));
    this.clearTimeoutFn = options.clearTimeoutFn ?? ((handle) => clearTimeout(handle));
  }

  schedule(fireAt: number, run: () => void): void {
    this.cancel();
    this.arm(fireAt, run);
  }

  /**
   * `run` is never called before the clock says `fireAt`. The system timer counts
   * by a clock of its own and can go off a millisecond or two early; a turn
   * timeout that comes before its deadline is refused by the engine and nobody
   * asks again, so the rest is waited out here.
   */
  private arm(fireAt: number, run: () => void): void {
    this.handle = this.setTimeoutFn(() => {
      this.handle = undefined;
      if (this.clock() < fireAt) {
        this.arm(fireAt, run);
        return;
      }
      run();
    }, Math.max(0, fireAt - this.clock()));
  }

  cancel(): void {
    if (this.handle !== undefined) {
      this.clearTimeoutFn(this.handle);
      this.handle = undefined;
    }
  }
}
