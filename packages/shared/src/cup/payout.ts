/**
 * Prize money: how big the pool is and how it is cut.
 *
 * The amounts are whole coins and always add up to exactly the pool.
 */
import { CUP_CONFIG } from "./config.js";

/** The two numbers a prize pool is built from. A cup keeps the ones it was created with. */
export interface PoolTerms {
  readonly entryFee: number;
  readonly guarantee: number;
}

/** `Guarantee + EntryFee × Field`, by the config or by the terms of one cup. */
export function prizePool(field: number, terms: PoolTerms = CUP_CONFIG): number {
  return terms.guarantee + terms.entryFee * field;
}

/**
 * What the places of the final get, champion first, when `paid` entries have
 * paid the fee: the pool of that many, cut by the config's weights. The lobby
 * shows these numbers and the payout pays them, so they cannot differ.
 */
export function prizes(paid: number, terms: PoolTerms = CUP_CONFIG): number[] {
  return splitPool(prizePool(paid, terms), CUP_CONFIG.prizeWeights);
}

/**
 * How many entries paid the fee of a cup that is paid, once some accounts were
 * deleted and their entries with them. `known`: those there still are to count,
 * at the least. `paidOut`: the prize of a finalist whose entry is left; it was
 * cut from the whole pool, so it tells how many paid. With every finalist gone,
 * what can be counted is all there is.
 */
export function paidEntries(known: number, paidOut: { readonly place: number; readonly amount: number } | undefined, terms: PoolTerms = CUP_CONFIG): number {
  if (paidOut === undefined) {
    return known;
  }
  let paid = known;
  while (prizes(paid, terms)[paidOut.place - 1]! < paidOut.amount) {
    paid += 1;
  }
  return paid;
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
