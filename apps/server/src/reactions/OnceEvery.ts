/** Lets each key do something once in every `intervalMs`. It lives as long as whoever holds it, and so do its keys. */
export class OnceEvery<Key> {
  private readonly last = new Map<Key, number>();

  constructor(private readonly intervalMs: number) {}

  /** Takes the key's turn if it has one now. A refusal does not put the next turn off. */
  take(key: Key, now: number): boolean {
    const last = this.last.get(key);
    if (last !== undefined && now - last < this.intervalMs) return false;
    this.last.set(key, now);
    return true;
  }
}
