import { parsePublicKey, type PublicKey, type PublicLoadout } from "@domino-poker/shared";

/** What the place an avatar is in already knows of who it stands for: their window shows that at once. */
export interface KnownOf {
  readonly name: string;
  /** Null: not known here, or a bot, which has none. */
  readonly avatarSrc: string | null;
  readonly loadout: PublicLoadout | undefined;
}

/** Someone at a table or in a list. Only an account has a card; the other two are at tables. */
export type Player = KnownOf & ({ readonly kind: "account"; readonly key: PublicKey } | { readonly kind: "guest" } | { readonly kind: "bot" });

/** The person known by `key`, as a server sent it; null when it is no key: a server from before keys sends none. */
export function accountOf(key: unknown, known: KnownOf): Player | null {
  const parsed = parsePublicKey(key);
  return parsed === null ? null : { ...known, kind: "account", key: parsed };
}

/** A person at a table. */
export function seatedPerson(key: unknown, isGuest: boolean, known: KnownOf): Player | null {
  return isGuest ? { ...known, kind: "guest" } : accountOf(key, known);
}
