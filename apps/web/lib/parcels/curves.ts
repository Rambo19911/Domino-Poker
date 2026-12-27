/** The curves the parcel moves by. All of them are functions of the time alone, so how many pictures a second there are changes nothing. */

export const clamp = (value: number): number => Math.max(0, Math.min(1, value));
/** How far `time` is on its way from `from` to `to`, 0 to 1. */
export const part = (time: number, from: number, to: number): number => clamp((time - from) / (to - from));
export const ease = (way: number): number => way * way * (3 - 2 * way);
export const easeOut = (way: number): number => 1 - (1 - way) ** 3;
/** Goes a little too far, and comes back. */
export const overshoot = (way: number, by: number): number => 1 + (by + 1) * (way - 1) ** 3 + by * (way - 1) ** 2;
/** Swings and comes to rest; nothing before it is struck. */
export const ring = (seconds: number, speed: number, calm: number): number => (seconds <= 0 ? 0 : Math.exp(-calm * seconds) * Math.sin(speed * seconds));

/** A number from 0 to 1 that looks like chance and is always the same: a coin's way can be worked out again when the window changes. */
export function chance(nth: number): number {
  const wild = Math.sin(nth * 127.1 + 11.7) * 43_758.5453;
  return wild - Math.floor(wild);
}
