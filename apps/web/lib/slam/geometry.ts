/** A point, in the pixels of the stage a table is drawn on. */
export interface Point {
  readonly x: number;
  readonly y: number;
}

/** A turn, a size and a shift of the whole plane: `at` → `scale` × turned(`at`) + (`x`, `y`). */
export interface Motion {
  readonly scale: number;
  /** In degrees. */
  readonly turn: number;
  readonly x: number;
  readonly y: number;
}

export const NO_MOTION: Motion = { scale: 1, turn: 0, x: 0, y: 0 };

/** Turned and sized about `centre`, then shifted. */
export function about(centre: Point, { scale, turn, x, y }: Motion): Motion {
  const moved = apply({ scale, turn, x: 0, y: 0 }, centre);
  return { scale, turn, x: centre.x - moved.x + x, y: centre.y - moved.y + y };
}

export function apply({ scale, turn, x, y }: Motion, at: Point): Point {
  const angle = (turn * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle) * scale, Math.sin(angle) * scale];
  return { x: cos * at.x - sin * at.y + x, y: sin * at.x + cos * at.y + y };
}

/** First `first`, then `second`. */
export function after(first: Motion, second: Motion): Motion {
  return { scale: first.scale * second.scale, turn: first.turn + second.turn, ...apply(second, first) };
}

/** What undoes `motion`. */
export function undo({ scale, turn, x, y }: Motion): Motion {
  const back = { scale: 1 / scale, turn: -turn, x: 0, y: 0 };
  const moved = apply(back, { x, y });
  return { ...back, x: -moved.x, y: -moved.y };
}
