import type { Seat } from "./types";

/** Visas četras vietas pēc kārtas. */
export const SEATS: readonly Seat[] = [0, 1, 2, 3];

const NEXT_SEAT = [1, 2, 3, 0] as const;

/** Nākamā vieta pulksteņrādītāja virzienā (R5). */
export function nextSeat(seat: Seat): Seat {
  return NEXT_SEAT[seat];
}

/** Četras vietas gājienu secībā, sākot ar `first`. */
export function seatsFrom(first: Seat): Seat[] {
  const second = nextSeat(first);
  const third = nextSeat(second);
  return [first, second, third, nextSeat(third)];
}
