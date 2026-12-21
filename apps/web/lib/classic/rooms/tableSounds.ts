import type { TableScene } from "../scene";

/** What the table's sounds follow: the tiles in the line, a round's verdict on the screen, and the seconds before a start. */
export interface SoundMarks {
  readonly tiles: number;
  readonly over: boolean;
  readonly countdown: number | null;
}

export type TableSound = "tilePlaced" | "roundWin" | "bidClick";

export function soundMarks(scene: TableScene | null, countdown: number | null): SoundMarks {
  if (scene === null) return { tiles: 0, over: false, countdown };
  return { tiles: scene.view.line.length, over: scene.verdict !== null, countdown };
}

/** The sounds from one moment of the table to the next: a tile put down, a round's end, each of the last three seconds before a start. */
export function soundsBetween(before: SoundMarks, after: SoundMarks): TableSound[] {
  return [
    ...(after.tiles > before.tiles ? (["tilePlaced"] as const) : []),
    ...(after.over && !before.over ? (["roundWin"] as const) : []),
    ...(lastSecond(after.countdown, before.countdown) ? (["bidClick"] as const) : [])
  ];
}

function lastSecond(countdown: number | null, before: number | null): boolean {
  return countdown !== null && countdown <= 3 && countdown > 0 && countdown !== before;
}
