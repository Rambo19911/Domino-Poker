import { z } from "zod";

import { TROPHIES } from "./publicProfile.js";
import { REWARDS } from "./rewards.js";
import { readable } from "./social/reading.js";

/**
 * A parcel: something a player has earned that waits in the lobby as a wrapped box, coins or a thing that stays.
 * Opening it is the claim: before that no coin of it is in the purse. All with a bearer token.
 *
 *   GET  /parcels        `parcelsSchema`: what waits, the first first
 *   POST /parcels/open   `openParcelSchema`   `openedParcelSchema`
 *
 * What is refused comes as `{ error }`: 409 with one of `PARCEL_REFUSALS`, 429 `rate_limited`, 401 `unauthorized`,
 * 400 `invalid_input`. `SOCIAL_PARCEL` tells every page of the account that what waits has changed.
 */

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

/**
 * Why something waits, with what its words have to name. A line for each reason: the server lays a parcel with it, and
 * the page does not compile without words for it (`WORDS`, `apps/web/lib/parcels/saying.ts`). It is stored, so a line
 * may get a field only with a value for the rows from before.
 */
export const parcelWhySchema = z.discriminatedUnion("of", [
  /** Coins for coming by somebody's link; `friendInvited` when their account was gone before the coins could be laid ready. */
  z.object({ of: z.literal("invitedBy"), name: z.string() }),
  z.object({ of: z.literal("friendInvited") }),
  /** Coins for whoever came by a link and has played enough. */
  z.object({ of: z.literal("fiveGames") }),
  /** Coins for the one whose link it was: this friend plays. */
  z.object({ of: z.literal("bonusCame"), name: z.string() }),
  /** So many friends who came by the player's link play. */
  z.object({ of: z.literal("friendsPlay"), count: z.int().positive() }),
  /** A part of the player's own coins, for the level the crystal of their team has reached. Both as they were then. */
  z.object({ of: z.literal("crystalBack"), team: z.string(), level: z.int().positive() }),
  /** A thing whose name and kind say enough. */
  z.object({ of: z.literal("newThing") })
]);
export type ParcelWhy = z.infer<typeof parcelWhySchema>;

/** The kinds of earned things that come in a box. One of another kind comes with a purchase, and the store shows it there and then. */
export const THING_KINDS = ["title", "avatar_frame", "medallion", "trophy"] as const;
export type ThingKind = (typeof THING_KINDS)[number];

export interface ParcelThing {
  readonly id: string;
  /** In English in every language, as in the store. */
  readonly name: string;
  readonly kind: ThingKind;
}

/** The earned thing with this id, if it is one that comes in a box: what was bought never does. */
export function parcelThing(id: string): ParcelThing | undefined {
  const trophy = TROPHIES.find((one) => one.id === id);
  if (trophy !== undefined) return { id, name: trophy.name, kind: "trophy" };
  const reward = REWARDS.find((one) => one.id === id);
  const kind = THING_KINDS.find((one) => one === reward?.kind);
  return reward === undefined || kind === undefined ? undefined : { id, name: reward.name, kind };
}

export const parcelSchema = z.object({
  /** The server's name for it, always the same; it says nothing to anybody else. */
  ref: z.string().min(1),
  kind: z.enum(PARCEL_KINDS),
  /** 0 for a thing. */
  coins: z.int().nonnegative(),
  /** The id of a thing; null for coins. */
  item: z.string().nullable(),
  why: parcelWhySchema
});
export type Parcel = z.infer<typeof parcelSchema>;

/** One of a reason this page does not know yet is left out, and waits on. */
export const parcelsSchema = z.object({ parcels: readable(parcelSchema) });
export type Parcels = z.infer<typeof parcelsSchema>;

export const openParcelSchema = z.strictObject({ ref: z.string().min(1).max(64) });

/** `awarded`: what this opening has paid; 0 for a thing, and for coins that were paid before. `balance`: what is in the purse now. */
export const openedParcelSchema = z.object({ awarded: z.int().nonnegative(), balance: z.int() });
export type OpenedParcel = z.infer<typeof openedParcelSchema>;

/** `purse_full`: its coins do not fit, and it waits on. `gone`: the account has no such parcel. */
export const PARCEL_REFUSALS = ["purse_full", "gone"] as const;
export type ParcelRefusal = (typeof PARCEL_REFUSALS)[number];
