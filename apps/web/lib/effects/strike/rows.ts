/** Numbers of many things of one kind, a row for each, as the graphics card takes them in one go. For each picture they are written anew, into the same memory. */
export class Rows {
  readonly data: Float32Array;
  readonly wide: number;
  count = 0;

  /** `sizes`: how many numbers each property of a thing has. `most`: for so many things there is room. */
  constructor(
    readonly sizes: readonly number[],
    private readonly most: number
  ) {
    this.wide = sizes.reduce((sum, size) => sum + size, 0);
    this.data = new Float32Array(most * this.wide);
  }

  clear(): void {
    this.count = 0;
  }

  /** Where the next row begins. Without room it is past the end, where what is written is lost. */
  next(): number {
    if (this.count === this.most) return this.data.length;
    this.count += 1;
    return (this.count - 1) * this.wide;
  }
}
