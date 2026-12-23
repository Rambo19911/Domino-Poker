import type { PublicKey, PublicProfile } from "@domino-poker/shared";

/** How many cards are kept, and for how long: one opened again at once does not ask the server again. */
const KEPT = 20;
const FRESH_MS = 60_000;

/** The oldest first. */
const cards = new Map<PublicKey, { readonly profile: PublicProfile; readonly until: number }>();

export function keptProfile(key: PublicKey): PublicProfile | undefined {
  const card = cards.get(key);
  return card !== undefined && Date.now() < card.until ? card.profile : undefined;
}

export function keepProfile(key: PublicKey, profile: PublicProfile): void {
  cards.delete(key);
  cards.set(key, { profile, until: Date.now() + FRESH_MS });
  for (const oldest of cards.keys()) {
    if (cards.size <= KEPT) return;
    cards.delete(oldest);
  }
}

/** The card is not what it was; without a key, none is. */
export function forgetProfile(key?: PublicKey): void {
  if (key === undefined) cards.clear();
  else cards.delete(key);
}
