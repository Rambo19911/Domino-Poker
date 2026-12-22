import { vaultSets, type VaultSet } from "@domino-poker/shared";

/** The vault's sets in the order they are shown: what each is called, and what it gives. */
export const VAULT_SETS = [
  { set: "doubles", label: "vaultDoubles", reward: "vaultDoublesReward" },
  { set: "trumps", label: "vaultTrumps", reward: "vaultTrumpsReward" },
  { set: "all", label: "vaultAll", reward: "vaultAllReward" }
] as const satisfies readonly { readonly set: VaultSet; readonly label: string; readonly reward: string }[];

/** The sets that what is owned now completes, and what was owned before did not. */
export function setsCompleted(before: readonly string[], now: readonly string[]): readonly (typeof VAULT_SETS)[number][] {
  const [then, today] = [vaultSets(before), vaultSets(now)];
  return VAULT_SETS.filter(({ set }) => then[set].have < then[set].need && today[set].have === today[set].need);
}
