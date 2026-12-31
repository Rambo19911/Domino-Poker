import type { league, PublicKey, PublicProfile } from "@domino-poker/shared";

/** All that is known of a player for their card. */
export interface KnownCard {
  readonly profile: PublicProfile;
  /** Undefined: it did not come, or a guest asks. */
  readonly league: league.LeaguePlayerCard | undefined;
}

/** How many cards are kept, and for how long: one opened again at once does not ask the server again. */
const KEPT = 20;
const FRESH_MS = 60_000;

/** The oldest first. */
const cards = new Map<PublicKey, { readonly card: KnownCard; readonly until: number }>();

export function keptProfile(key: PublicKey): KnownCard | undefined {
  const kept = cards.get(key);
  return kept !== undefined && Date.now() < kept.until ? kept.card : undefined;
}

export function keepProfile(key: PublicKey, card: KnownCard): void {
  cards.delete(key);
  cards.set(key, { card, until: Date.now() + FRESH_MS });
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
