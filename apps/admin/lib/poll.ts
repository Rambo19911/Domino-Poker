/**
 * Asks now and then again `intervalMs` after each answer, as long as somebody
 * looks at the page. In a hidden tab it is silent, and it asks at once when the tab
 * is looked at again. `ask` must not reject. Returns how to stop.
 */
export function pollWhileVisible(
  ask: () => Promise<void>,
  intervalMs: number,
  page: Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener"> = document
): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let asking = false;
  let stopped = false;

  async function turn(): Promise<void> {
    clearTimeout(timer);
    if (stopped || asking || page.visibilityState === "hidden") {
      return;
    }
    asking = true;
    await ask();
    asking = false;
    timer = setTimeout(look, intervalMs);
  }
  const look = (): void => void turn();

  page.addEventListener("visibilitychange", look);
  look();
  return () => {
    stopped = true;
    page.removeEventListener("visibilitychange", look);
    clearTimeout(timer);
  };
}
