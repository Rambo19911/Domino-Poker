import type { LoadoutChoice } from "@domino-poker/shared";

/** What each account chose to wear (migration 0023). */
export interface LoadoutStore {
  /** The choice as it was stored, not checked again; `undefined` when the account has never chosen. */
  getLoadout(userId: string): Promise<unknown>;
  /** Takes the place of the account's earlier choice. */
  putLoadout(userId: string, loadout: LoadoutChoice, now: number): Promise<void>;
}

export function isLoadoutStore(value: unknown): value is LoadoutStore {
  return typeof value === "object" && value !== null && typeof (value as LoadoutStore).getLoadout === "function";
}
