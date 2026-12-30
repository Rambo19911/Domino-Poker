import { goesWith, once, seed } from "./motion";
import { pieceStyle, type Piece, type Sheet } from "./sheet";

export interface Burst {
  readonly sheet: Sheet;
  /** The splinters there are; they are taken one after another. */
  readonly pieces: readonly Piece[];
  readonly count: number;
  /** How far they fly, and from how far apart they start, in pixels. */
  readonly far: number;
  readonly from?: { readonly wide: number; readonly high: number };
  /** Another number is another burst. */
  readonly nth?: number;
  readonly delay?: number;
}

/** Crystal breaks: splinters fly apart from the upper left corner of `host`, and are gone. */
export function burst(host: HTMLElement, { sheet, pieces, count, far, from = { wide: 30, high: 60 }, nth = 0, delay = 0 }: Burst): void {
  for (let one = 0; one < count; one++) {
    const chance = (of: number): number => seed(nth * 31 + one * 7 + of);
    const [x, y, width, height] = pieces[(one + nth) % pieces.length]!;
    const splinter = document.createElement("i");
    splinter.className = "crystalSplinter";
    Object.assign(splinter.style, pieceStyle(sheet, [x, y, width, height, -width / 2, -height / 2]));
    host.append(splinter);

    const way = ((one + chance(1) * 0.7) / count) * Math.PI * 2;
    const [cos, sin] = [Math.cos(way), Math.sin(way)];
    const start = { x: from.wide * cos * chance(2), y: from.high * sin * chance(3) };
    const reach = far * (0.45 + 0.75 * chance(4));
    const size = 0.55 + 0.75 * chance(5);
    const turn = (chance(6) - 0.5) * 500;
    /** `part` of its way behind it; it falls a little. */
    const at = (offset: number, part: number, grown: number, opacity: number): Keyframe => ({
      offset,
      opacity,
      transform: `translate(${start.x + reach * part * cos}px, ${start.y + reach * part * sin + 26 * part * part}px) rotate(${turn * part}deg) scale(${size * grown})`
    });
    const frames = [at(0, 0, 0.5, 0), at(0.1, 0.18, 1, 1), at(0.55, 0.8, 0.9, 1), at(1, 1, 0.35, 0)];
    goesWith(splinter, once(splinter, frames, 620 + 160 * chance(8), { delay, fill: "both", easing: "cubic-bezier(.15,.7,.35,1)" }));
  }
}
