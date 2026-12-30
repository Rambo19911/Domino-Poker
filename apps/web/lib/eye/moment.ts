import { timed as timedFrames, type TimedFrame } from "../crystal/motion";

/** What sets a part in motion: each frame with its own time, in ms from the beginning of the moment. */
export type Timed = (element: Element, frames: readonly TimedFrame[]) => void;

/** All that moves in one moment of the Eye. */
export interface Moment {
  /** Calls it off: what it was drawn with is gone, and the table is as it is without it. Safe to call twice. */
  readonly end: () => void;
  /** It has come to its end, or was called off. */
  readonly over: Promise<void>;
}

/** `act` sets everything in motion; `putBack` leaves the table as it is without it, once, whichever way the moment ends. */
export function moment(act: (timed: Timed) => void, putBack: () => void): Moment {
  const live: Animation[] = [];
  let isOver = false;
  const end = (): void => {
    if (isOver) return;
    isOver = true;
    putBack();
    for (const motion of live) motion.cancel();
  };
  act((element, frames) => {
    const motion = timedFrames(element, frames);
    if (motion !== undefined) live.push(motion);
  });
  return { end, over: Promise.all(live.map(({ finished }) => finished)).then(end, end) };
}
