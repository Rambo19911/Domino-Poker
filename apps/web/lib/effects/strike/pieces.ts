import { Rows } from "./rows";
import { SHEET, type Cut } from "./sheet";

export type Tone = readonly [red: number, green: number, blue: number];
export const WHITE: Tone = [1, 1, 1];
export const FIRE: Tone = [1, 0.55, 0.16];
/** A spark while it is hot, and as it burns out. */
export const HOT: Tone = [1, 0.92, 0.7];

export interface Look {
  readonly turn?: number;
  readonly seen?: number;
  /** 0 to 1: it glows. */
  readonly heat?: number;
  /** Another piece it goes over into, and how far it has by now. */
  readonly next?: Cut;
  readonly going?: number;
}

const FAINT = 0.004;

/** What flies: pieces of the sheet, each with its place, turn, tone and heat. */
export class Pieces {
  readonly rows: Rows;

  constructor(most: number) {
    this.rows = new Rows([4, 4, 4, 4, 4], most);
  }

  /** A thing: it covers what is behind it. `x`, `y`: its middle. */
  thing(piece: Cut, x: number, y: number, width: number, height: number, { turn = 0, seen = 1, heat = 0, next = piece, going = 0 }: Look): void {
    if (seen > FAINT) this.write(piece, next, going, x, y, width, height, turn, WHITE, seen, 0, heat);
  }

  /** A soft light, which only makes brighter. */
  shine(x: number, y: number, radius: number, tone: Tone, seen: number): void {
    if (seen > FAINT) this.write(SHEET.soft, SHEET.soft, 0, x, y, 2 * radius, 2 * radius, 0, tone, seen, 1, 0);
  }

  /** The trace of something fast: it has come by `dx`, `dy` to here. */
  streak(x: number, y: number, dx: number, dy: number, wide: number, tone: Tone, seen: number): void {
    if (seen > FAINT) this.write(SHEET.spark, SHEET.spark, 0, x - dx / 2, y - dy / 2, Math.max(Math.hypot(dx, dy), wide), wide, Math.atan2(dy, dx), tone, seen, 1, 0);
  }

  private write(piece: Cut, next: Cut, going: number, x: number, y: number, width: number, height: number, turn: number, tone: Tone, seen: number, light: number, heat: number): void {
    const { data } = this.rows;
    const at = this.rows.next();
    data[at] = x;
    data[at + 1] = y;
    data[at + 2] = width;
    data[at + 3] = height;
    for (let n = 0; n < 4; n += 1) {
      data[at + 4 + n] = piece[n]!;
      data[at + 8 + n] = next[n]!;
    }
    for (let n = 0; n < 3; n += 1) data[at + 12 + n] = tone[n]!;
    data[at + 15] = seen;
    data[at + 16] = turn;
    data[at + 17] = going;
    data[at + 18] = light;
    data[at + 19] = heat;
  }
}
