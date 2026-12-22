/**
 * When the page may be loaded again by itself: one gate for a new version told
 * by the server, a new service worker, and a server that speaks a newer
 * protocol. The page is only reloaded where nothing of the player's is lost:
 * `AppShell` says which place is free, and whatever is open over it (a dialog,
 * a reward on its way to the server) holds the gate shut. What waits for the
 * gate runs as soon as it opens.
 *
 * A module's state, not React's: the shell, the dialogs and `PwaRegister` live
 * in different trees, and none of them is drawn from it.
 */

/** `unknown`: no shell runs here (a public page, or the first moment of the app). */
export type Place = "unknown" | "free" | "busy";

export class ReloadGate {
  private place: Place = "unknown";
  private holds = 0;
  private waiting: (() => void) | null = null;

  getPlace(): Place {
    return this.place;
  }

  setPlace(place: Place): void {
    this.place = place;
    this.runIfOpen();
  }

  /** Keeps the gate shut until the returned function is called; a second call of it does nothing. */
  hold(): () => void {
    this.holds += 1;
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      this.holds -= 1;
      this.runIfOpen();
    };
  }

  isOpen(): boolean {
    return this.place === "free" && this.holds === 0;
  }

  /** Runs this once, now or when the gate opens, in place of what waited before; `null`: nothing waits any more. */
  whenOpen(run: (() => void) | null): void {
    this.waiting = run;
    this.runIfOpen();
  }

  private runIfOpen(): void {
    const run = this.waiting;
    if (run === null || !this.isOpen()) return;
    this.waiting = null;
    run();
  }
}

/** The page's gate. */
export const reloadGate = new ReloadGate();
