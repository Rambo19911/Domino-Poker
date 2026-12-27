/** A box among those it stands with. */
export interface Turning {
  /** It waits and is seen, nobody points at it, and it may move. */
  readonly isStill: boolean;
  /** The how-manieth stir of the row this is. */
  stir(nth: number): void;
  /** The one before it is over, and it opens now. */
  open(): void;
  /** Something is due for it now, or sooner than it thought. */
  goOn(): void;
}

/** When nobody opens them they stir less and less often. */
const PAUSES_MS = [2_200, 3_400, 5_000, 8_000, 14_000];
/** Several that come at once drop into their places this much one after another. */
const COMES_AFTER_MS = 90;

/**
 * What the boxes of one row share: there is one stage over the window, so one opens at a time, and one
 * stirs at a time. A row stirs as often as a single box does, however many stand in it.
 */
export class Turns {
  private row: readonly Turning[] = [];
  /** Those that were pressed. The first is open, and the others open after it. */
  private pressed: readonly Turning[] = [];
  private stirs = 0;
  private came = -Infinity;
  private timer: ReturnType<typeof setTimeout> | undefined;

  join(box: Turning): void {
    this.row = [...this.row, box];
  }

  /** It is taken off the page. */
  leave(box: Turning): void {
    this.row = this.row.filter((one) => one !== box);
    this.over(box);
    this.look();
  }

  /** When one that would come now drops into its place. */
  comes(now: number): number {
    this.came = Math.max(now, this.came + COMES_AFTER_MS);
    return this.came;
  }

  /** It has been pressed. Whether it opens at once: else it is called when its turn comes. */
  press(box: Turning): boolean {
    this.pressed = [...this.pressed, box];
    return this.pressed[0] === box;
  }

  /** Another one waits for this one to be over. */
  isAwaited(box: Turning): boolean {
    return this.pressed[0] === box && this.pressed.length > 1;
  }

  /** The one that is open hears that another waits. */
  hurry(): void {
    this.pressed[0]?.goOn();
  }

  /** It is gone, or stands in its place again. */
  over(box: Turning): void {
    const wasFirst = this.pressed[0] === box;
    this.pressed = this.pressed.filter((one) => one !== box);
    if (wasFirst) this.pressed[0]?.open();
  }

  /** Something new came, or was pressed: from now on they stir as from the beginning. */
  begin(): void {
    this.stirs = 0;
  }

  /** Something has changed: the next one stirs a pause after all of them are still. */
  look(): void {
    clearTimeout(this.timer);
    if (this.row.length === 0 || !this.row.every(({ isStill }) => isStill)) return;
    this.timer = setTimeout(() => this.stirNext(), PAUSES_MS[Math.min(this.stirs, PAUSES_MS.length - 1)]);
  }

  private stirNext(): void {
    const [next, ...others] = this.row;
    if (next === undefined) return;
    this.row = [...others, next];
    next.stir(this.stirs++);
  }
}
