/** A value kept outside React for the whole page. `get` and `subscribe` are what `useSyncExternalStore` asks for. */
export abstract class Kept<T> {
  private readonly readers = new Set<() => void>();

  constructor(private value: T) {}

  readonly get = (): T => this.value;

  /** `reader` is told when `get` gives something else, until the returned function is called. */
  readonly subscribe = (reader: () => void): (() => void) => {
    this.readers.add(reader);
    return () => void this.readers.delete(reader);
  };

  protected become(value: T): void {
    this.value = value;
    this.readers.forEach((reader) => reader());
  }
}
