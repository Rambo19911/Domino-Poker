/**
 * Prize money: how big the pool is and how it is cut.
 *
 * The amounts are whole coins and always add up to exactly the pool.
 */
import { CUP_CONFIG } from "./config.js";

/** `Guarantee + EntryFee × Field`. */
export function prizePool(field: number): number {
  return CUP_CONFIG.guarantee + CUP_CONFIG.entryFee * field;
}

/**
 * Cuts `pool` by `weights`, 1st place first. Every place gets its share rounded
 * down; the coins the rounding leaves over all go to 1st place.
 *
 * The pool is split into whole multiples of the weight sum and a rest first, so
 * no product ever exceeds the pool: the result is exact for any pool a number
 * can hold.
 */
export function splitPool(pool: number, weights: readonly number[]): number[] {
  const weightSum = weights.reduce((sum, weight) => sum + weight, 0);
  const rest = pool % weightSum;
  const perWeight = (pool - rest) / weightSum;
  const prizes = weights.map((weight) => perWeight * weight + Math.floor((rest * weight) / weightSum));
  const leftOver = pool - prizes.reduce((sum, prize) => sum + prize, 0);
  return prizes.map((prize, place) => (place === 0 ? prize + leftOver : prize));
}
