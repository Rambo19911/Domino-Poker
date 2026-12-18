import { failureKind } from "./failureKind.js";

/**
 * Calls `wake` now and then every `intervalMs`. The loop decides nothing: `wake`
 * asks the clock and the database what is due, so a tick that comes late, early
 * or twice does no harm. A tick is skipped while the wake before it still runs.
 *
 * `stop` ends the ticking and resolves when the wake that is running, if any,
 * has finished, so the caller can close the database after it.
 */
export function startWakeLoop(wake: () => Promise<void>, intervalMs: number): { stop(): Promise<void> } {
  let running: Promise<void> | undefined;
  const tick = (): void => {
    running ??= wake()
      .catch((error: unknown) => console.error(`[cup] wake failed: ${failureKind(error)}`))
      .finally(() => {
        running = undefined;
      });
  };
  tick();
  const timer = setInterval(tick, intervalMs);
  timer.unref();
  return {
    stop: async () => {
      clearInterval(timer);
      await running;
    }
  };
}
