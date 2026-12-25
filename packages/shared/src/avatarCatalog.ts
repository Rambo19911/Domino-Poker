import { z } from "zod";

/**
 * Avataru katalogs — vienīgais patiesības avots derīgajiem avatar `id`.
 * Klients to izmanto attēlošanai, serveris — validācijai (`users.avatar` glabā `id`,
 * NE faila ceļu). Faili: `apps/web/public/assets/avatars/<id>.svg`.
 *
 * `id` ir stabils mūžīgi — to mainot, tiktu salauzti esošo lietotāju avatari.
 */

/** Visi derīgie avatar id (`avatar-01` .. `avatar-38`). */
export const AVATAR_IDS: readonly string[] = Array.from(
  { length: 38 },
  (_, index) => `avatar-${String(index + 1).padStart(2, "0")}`
);

/** Noklusējuma avatars, ja lietotājs vēl nav izvēlējies (pirmais katalogā). */
export const DEFAULT_AVATAR_ID = "avatar-01";

const avatarIdSet = new Set(AVATAR_IDS);

/** Validācija pirms `users.avatar` glabāšanas (serveris) un attēlošanas (klients). */
export function isValidAvatarId(id: string): boolean {
  return avatarIdSet.has(id);
}

/**
 * An uploaded avatar's sizes, in pixels of its side. The largest is the picture itself; the small
 * ones are copies for places that show it small: a cup's list can have a thousand at once.
 */
export const SMALL_AVATAR_SIZES = [48, 96] as const;
export const FULL_AVATAR_SIZE = 512;
export const AVATAR_SIZES = [...SMALL_AVATAR_SIZES, FULL_AVATAR_SIZE] as const;
export type SmallAvatarSize = (typeof SMALL_AVATAR_SIZES)[number];
export type AvatarSize = (typeof AVATAR_SIZES)[number];

/** Publiskais ceļš avatara SVG failam (Next.js `public/`). */
export function avatarFilePath(id: string): string {
  return `/assets/avatars/${id}.svg`;
}

declare const publicKey: unique symbol;

/**
 * What others may know an account by: random, made for the account and never changed. It is
 * not the account's id, and neither can be worked out from the other.
 *
 * 32 lowercase hex digits. An account's id is a UUID, 36 characters with dashes, so the two
 * cannot be taken for each other. Only `parsePublicKey` makes one.
 */
export type PublicKey = string & { readonly [publicKey]: true };

/** The value as a public key, or `null` when it is not one. */
export function parsePublicKey(value: unknown): PublicKey | null {
  return typeof value === "string" && /^[0-9a-f]{32}$/.test(value) ? (value as PublicKey) : null;
}

/** A public key in a message. */
export const publicKeySchema = z.custom<PublicKey>((value) => parsePublicKey(value) !== null);

/**
 * The avatar of an account as other players are told it: the preset id, or for
 * an uploaded picture `custom:<public key>:<version>`, which `avatarUrl` on the
 * client turns into the picture's address. `version` is when it last changed.
 */
export function publicAvatarKey(key: PublicKey, avatar: string, version: number): string {
  return avatar === "custom" ? `custom:${key}:${version}` : avatar;
}
