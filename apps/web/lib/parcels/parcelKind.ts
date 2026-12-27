/** The four wrappings, the least first. The form says the worth; the colours are those of the look. */
export const PARCEL_KINDS = ["small", "club", "casket", "egg"] as const;
export type ParcelKind = (typeof PARCEL_KINDS)[number];

const CLUB_COINS = 10_000;
const CASKET_COINS = 100_000;

/** What a reward is wrapped in: a thing that stays is an egg, coins go by how many there are. */
export function parcelKind({ coins = 0, item }: { readonly coins?: number; readonly item?: unknown }): ParcelKind {
  if (item !== undefined && item !== null) return "egg";
  if (coins >= CASKET_COINS) return "casket";
  return coins >= CLUB_COINS ? "club" : "small";
}
