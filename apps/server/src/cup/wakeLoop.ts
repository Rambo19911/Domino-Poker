import { failureKind } from "./failureKind.js";

/**
 * Calls `wake` now and then every `intervalMs`. The loop decides nothing: `wake`
 * asks the clock and the database what is due, so a tick that comes late, early
 * or twice does no harm. A tick is skipped while the wake before it still runs.
 *
 * `kick` asks for a wake now, because something has just happened that may have
 * made a transition due. If a wake is running, it may have looked before that
 * happened, so one more wake follows it; however many kicks came meanwhile.
 *
 * `whose` is how the log names the loop if a wake fails.
 *
 * `stop` ends the ticking and resolves when the wake that is running, if any,
 * has finished, so the caller can close the database after it. No wake starts
 * after `stop`.
 */
export interface WakeLoop {
  kick(): void;
  stop(): Promise<void>;
}

export function startWakeLoop(wake: () => Promise<void>, intervalMs: number, whose: string): WakeLoop {
  let running: Promise<void> | undefined;
  let kicked = false;
  let stopped = false;
  const run = (): void => {
    running = wake()
      .catch((error: unknown) => console.error(`[${whose}] wake failed: ${failureKind(error)}`))
      .finally(() => {
        running = undefined;
        if (kicked && !stopped) {
          kicked = false;
          run();
        }
      });
  };
  const tick = (): void => {
    if (running === undefined) {
      run();
    }
  };
  tick();
  const timer = setInterval(tick, intervalMs);
  timer.unref();
  return {
    kick: () => {
      if (stopped) {
        return;
      }
      if (running === undefined) {
        run();
      } else {
        kicked = true;
      }
    },
    stop: async () => {
      stopped = true;
      clearInterval(timer);
      await running;
    }
  };
}
