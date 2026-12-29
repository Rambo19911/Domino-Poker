/** The shortest time between two reports. */
export const EVERY_MS = 2_000;

/** Tells how far a talk has been read: at once, then no more than once in a while, and what is left when it is closed. */
export class ReadReports {
  private told: number;
  private seen: number;
  private timer: ReturnType<typeof setTimeout> | null = null;

  /** `readSeq`: what is known to be read already. */
  constructor(
    readSeq: number,
    private readonly tell: (seq: number) => void
  ) {
    this.told = this.seen = readSeq;
  }

  saw(seq: number): void {
    this.seen = Math.max(this.seen, seq);
    if (this.timer === null) this.report();
  }

  /** A timer that still runs then finds nothing new. */
  close(): void {
    this.tellNew();
  }

  private report(): void {
    this.timer = this.tellNew() ? setTimeout(() => this.report(), EVERY_MS) : null;
  }

  private tellNew(): boolean {
    if (this.seen <= this.told) return false;
    this.told = this.seen;
    this.tell(this.seen);
    return true;
  }
}
