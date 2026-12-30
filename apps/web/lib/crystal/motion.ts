import { effectsAllowed } from "../effects/motion";
import { still } from "../still";

/** What a team's crystal opens moves here: motion is wanted, and it is no browser test that looks at pictures standing still. */
export const crystalMoves = (): boolean => effectsAllowed() && !still();

/**
 * Motion without an end, which the graphics card does by itself. Not a CSS animation: each end of a round of one wakes the
 * page. It goes on in an element that has left the page: whoever starts it calls `quiet` before that.
 */
export const forever = (element: Element, frames: Keyframe[], duration: number, more: KeyframeAnimationOptions = {}): Animation | undefined =>
  element.animate?.(frames, { duration, iterations: Infinity, ...more });

/** Motion that is seen once. */
export const once = (element: Element, frames: Keyframe[], duration: number, more: KeyframeAnimationOptions = {}): Animation | undefined => element.animate?.(frames, { duration, ...more });

/** The element is there for one motion only, and goes with it, also when it is called off. */
export function goesWith(element: Element, motion: Animation | undefined): void {
  const go = (): void => element.remove();
  if (motion === undefined) go();
  else motion.finished.then(go, go);
}

/** Calls off all that moves in the element, and the element itself. */
export function quiet(element: Element): void {
  for (const motion of element.getAnimations?.({ subtree: true }) ?? []) motion.cancel();
}

/** A number from 0 to 1, the same each time for the same `nth`. */
export function seed(nth: number): number {
  const wave = Math.sin(nth * 127.1 + 11.7) * 43758.5453;
  return wave - Math.floor(wave);
}
