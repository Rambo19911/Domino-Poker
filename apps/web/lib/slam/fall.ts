import { Board } from "./board";
import type { TableTiles } from "./tableTiles";

/** All tiles drop by this many of the stage's pixels, and then come back on a soft spring. */
const FALL = { by: 6, ms: 180, shake: 0.55, spring: { stiff: 180, damped: 16 } };
const STEP_MS = 8;

/**
 * What a blocked table does, whatever its players wear: every tile drops a little, the
 * table shakes, and they spring back. It has no colour and throws nothing.
 */
export class Fall {
  private readonly board: Board;
  private clock = 0;

  /** `strength`: how strongly the screen may shake now. */
  constructor(table: TableTiles, first: HTMLElement, private readonly strength: number) {
    this.board = new Board(table, first, "all");
  }

  advance(ms: number): void {
    for (let left = ms; left > 0; left -= STEP_MS) this.step(Math.min(STEP_MS, left));
  }

  get over(): boolean {
    return this.clock > FALL.ms && this.board.still;
  }

  draw(): void {
    this.board.show(this.clock);
  }

  end(): void {
    this.board.putBack();
  }

  private step(ms: number): void {
    const falling = this.clock < FALL.ms;
    this.clock += ms;
    if (!falling) return this.board.step(ms / 1000, FALL.spring);
    this.board.sink(FALL.by * Math.min(1, this.clock / FALL.ms) ** 2);
    if (this.clock >= FALL.ms) this.board.shake(FALL.shake * this.strength);
  }
}
