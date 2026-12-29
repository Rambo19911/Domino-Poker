import type { PublicKey } from "@domino-poker/shared";

import type { Mate } from "./parts";

/** A member as they stand in a list. */
export interface InList {
  /** Their public key. */
  readonly u: PublicKey;
  readonly mate: Mate;
  /** `null`: the list does not tell of coins. */
  readonly given: Given | null;
}

/** What somebody has put into the crystal since they joined. */
export interface Given {
  readonly coins: number;
  /** How much that is beside the largest: 0 to 1. */
  readonly part: number;
}

/** Those who are here first, as the state of the team has them. */
export const byLastSeen = (members: readonly Mate[]): readonly InList[] => members.map((mate) => ({ u: mate.player.u, mate, given: null }));

/** The largest first; of two with as much, whoever joined first. `null`: the server is one that tells of no sums. */
export function byContribution(members: readonly Mate[]): readonly InList[] | null {
  const gave = members.flatMap((mate) => (mate.invested === undefined ? [] : [{ mate, coins: mate.invested }]));
  if (gave.length < members.length) return null;
  const largest = Math.max(1, ...gave.map(({ coins }) => coins));
  return gave
    .sort((one, other) => other.coins - one.coins || one.mate.joined - other.mate.joined)
    .map(({ mate, coins }) => ({ u: mate.player.u, mate, given: { coins, part: coins / largest } }));
}
