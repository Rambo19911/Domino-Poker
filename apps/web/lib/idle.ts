/** The longest a page that is never quite at rest (an animated theme) is waited for. */
const PATIENCE_MS = 3_000;

/**
 * Calls `run` once the browser has nothing else to do, `after` milliseconds from now at the
 * soonest; never once the returned function was called.
 */
export function whenIdle(run: () => void, after = 0): () => void {
  let waiting: number | undefined;
  const timer = setTimeout(() => {
    // Safari has no such word.
    if (typeof requestIdleCallback === "undefined") run();
    else waiting = requestIdleCallback(run, { timeout: PATIENCE_MS });
  }, after);
  return () => {
    clearTimeout(timer);
    if (waiting !== undefined) cancelIdleCallback(waiting);
  };
}
