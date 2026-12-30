import { LATE_MS } from "../audio/soundEffects";
import type { Comer, Countdown, Opening } from "./opening";

/** From the beginning of a countdown to the first gate. */
const FIRST_MS = 500;
/** From one gate to the next: the stones of one rise while the one before it falls to dust. */
const NEXT_MS = 1_450;
/** From the first crack of a gate to its last dust. */
export const GATE_MS = 2_700;

export interface DueGate extends Comer {
  /** When it begins, by this device's clock (`Date.now`). */
  readonly at: number;
}

/** What tells a countdown from every other, also from the next one of its table. */
export const nameOf = ({ table, countdown }: Opening): string => `${table} ${countdown?.startsAt ?? ""}`;

/** Its time is so long gone that it does not begin any more. */
export const isMissed = (at: number, now: number): boolean => now - at > LATE_MS;

/** How long the table still counts before the part of its countdown in which the gates open; 0 where that has begun, or is about to. */
export function waitOf({ countdown }: Opening, now: number): number {
  if (countdown === null || !countdown.isToldLate) return 0;
  const wait = countdown.startsAt - countdown.offset - countdown.lasts - now;
  return wait > LATE_MS ? wait : 0;
}

/**
 * The gates of a table, `now` being the first of its time for them that is seen: one after another, the viewer's own last. Where the countdown is too short for
 * all, those of others are left out first: each that begins is over before the game does.
 */
export function gatesOf({ countdown, comers }: Opening, now: number): readonly DueGate[] {
  const first = firstAt(countdown, now);
  if (first === null) return [];
  const spare = countdown === null ? Infinity : countdown.startsAt - countdown.offset - GATE_MS - first;
  const count = Math.floor(spare / NEXT_MS) + 1;
  const inOrder = [...comers.filter(({ isOwn }) => !isOwn), ...comers.filter(({ isOwn }) => isOwn)];
  return inOrder.slice(Math.max(0, inOrder.length - count)).map((comer, nth) => ({ ...comer, at: first + nth * NEXT_MS }));
}

/** When the first gate begins; null for who comes in the middle of their time. */
function firstAt(countdown: Countdown | null, now: number): number | null {
  if (countdown === null) return now + FIRST_MS;
  const due = countdown.startsAt - countdown.offset - countdown.lasts + FIRST_MS;
  if (countdown.isToldLate && isMissed(due, now)) return null;
  // What is on the screen has begun, whatever a device's clock says that is not quite right.
  return Math.min(Math.max(due, now), now + FIRST_MS);
}
