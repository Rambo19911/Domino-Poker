/** How a slammed tile gets to its place: it rises towards who watches, hangs for a breath, and comes down. */

export const LIFT_MS = 330;
export const HANG_MS = 70;
export const DOWN_MS = 95;
/** The slowest slam holds its breath for this much longer than the others. */
const LONGEST_AIR_MS = 640;

/** From the start of the throw to the strike. `air`: how much longer than the others the slam hangs. */
export const flightOf = (air: number): number => LIFT_MS + HANG_MS + air + DOWN_MS;
export const LONGEST_FLIGHT_MS = flightOf(LONGEST_AIR_MS);

/** Where a tile is drawn, away from its place: in 1/80 of a tile's width, degrees, and `lift`, its height over the table. */
export interface Pose {
  readonly x: number;
  readonly y: number;
  readonly turn: number;
  readonly lift: number;
}

const ease = (part: number): number => 1 - (1 - part) ** 3;
/** It hangs this far above its place, and falls the rest of the way. */
const ABOVE = 30;

/** The tile `at` ms into its throw. `from`: where it was, seen from its place. */
export function thrown(at: number, { from, power, air }: { readonly from: { readonly x: number; readonly y: number }; readonly power: number; readonly air: number }): Pose {
  const top = 0.55 + 0.45 * power;
  if (at < LIFT_MS) {
    const part = ease(at / LIFT_MS);
    return { x: from.x * (1 - part), y: from.y * (1 - part) - ABOVE * part, turn: -14 * part * power, lift: part * top };
  }
  const hang = HANG_MS + air;
  if (at < LIFT_MS + hang) {
    const part = (at - LIFT_MS) / hang;
    return { x: 0, y: -ABOVE - 6 * Math.sin(part * Math.PI), turn: -14 * power, lift: top + 0.06 * part };
  }
  const part = Math.min(1, (at - LIFT_MS - hang) / DOWN_MS) ** 2;
  return { x: 0, y: -ABOVE * (1 - part), turn: -14 * power * (1 - part), lift: (top + 0.06) * (1 - part) };
}
