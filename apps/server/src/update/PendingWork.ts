/**
 * Work that nobody waits for while the server runs, and that a stopping server
 * must see done before it closes the database.
 */
export class PendingWork {
  private readonly running = new Set<Promise<unknown>>();

  /** Returns `work` itself: its failure stays its caller's to handle. */
  track<T>(work: Promise<T>): Promise<T> {
    const done = (): void => void this.running.delete(work);
    this.running.add(work);
    work.then(done, done);
    return work;
  }

  /** Resolves once nothing runs, what was started meanwhile included. Never rejects. */
  async settled(): Promise<void> {
    while (this.running.size > 0) {
      await Promise.allSettled(this.running);
    }
  }
}
