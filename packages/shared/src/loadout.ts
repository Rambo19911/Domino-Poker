/**
 * What a player wears: one item id for each place, and the vault's engravings.
 * A missing place is the standard look, and so is anything not understood: an
 * old client may meet an item newer than itself.
 */
import { getFullSet, tileKey, type DominoTile } from "@domino-poker/core";
import { z } from "zod";

import { CRYSTAL_BACK } from "./economy.js";
import { getWearable } from "./rewards.js";
import type { StoreItemKind } from "./store-catalog.js";
import { parseCrest } from "./teams/crest.js";
import { vaultLevels, vaultSetDone, type VaultLevel } from "./vault.js";

/** The kind of item each place takes. Everyone at the table sees these. */
const PUBLIC_PLACES = {
  back: "tile_back",
  material: "tile_material",
  frame: "avatar_frame",
  title: "title",
  plate: "nameplate",
  medallion: "medallion",
  banner: "banner",
  slam: "slam_fx",
  victory: "victory_fx",
  entrance: "entrance"
} as const satisfies Record<string, StoreItemKind>;

/** The same for what only the player sees or hears. */
const PRIVATE_PLACES = {
  theme: "theme",
  sound: "sound_pack"
} as const satisfies Record<string, StoreItemKind>;

const PLACES = { ...PUBLIC_PLACES, ...PRIVATE_PLACES };

type PublicPlace = keyof typeof PUBLIC_PLACES;
type PrivatePlace = keyof typeof PRIVATE_PLACES;
type Place = PublicPlace | PrivatePlace;

type PublicChoice = { readonly [P in PublicPlace]?: string | undefined };
export type PrivateLoadout = { readonly [P in PrivatePlace]?: string | undefined };

/** The levels of the crystal from which on the crest of its team has another setting, each dearer than the one before: those that give coins back. 0: none yet. */
const CREST_SETTINGS = [0, ...CRYSTAL_BACK.levels] as const;
export type CrestSetting = (typeof CREST_SETTINGS)[number];

/** The setting a crest has while the crystal of its team is at this level. */
export const crestSetting = (level: number): CrestSetting => CREST_SETTINGS.filter((from) => from <= level).at(-1) ?? 0;

/** The crest of the team a player is in now. */
export interface WornCrest {
  /** Its design (`crestCode`). */
  readonly code: string;
  readonly setting: CrestSetting;
}

/** What the others see. */
export type PublicLoadout = PublicChoice & {
  /** A level '0'..'3' for each of the 28 tiles, in the order of `getFullSet()`; missing = nothing engraved. */
  readonly vault?: string | undefined;
  /** Missing: they are in no team, or Teams is switched off. */
  readonly crest?: WornCrest | undefined;
};

/** What a player chooses and the server stores. Neither the vault nor the crest is in it: they follow from what is owned, and from the team. */
export type LoadoutChoice = PublicChoice & PrivateLoadout;

function isPlace(field: string): field is Place {
  return Object.hasOwn(PLACES, field);
}

const PLACE_OF_KIND: ReadonlyMap<StoreItemKind, Place> = new Map(
  Object.entries(PLACES).flatMap(([field, kind]) => (isPlace(field) ? [[kind, field] as const] : []))
);

/** Where an item of this kind is worn; undefined for a kind that is not worn. */
export function loadoutPlace(kind: StoreItemKind): keyof LoadoutChoice | undefined {
  return PLACE_OF_KIND.get(kind);
}

function fits(place: Place, id: string): boolean {
  return getWearable(id)?.kind === PLACES[place];
}

// ---- on the wire ----

const VAULT_PATTERN = /^[0-3]{28}$/;

/** One bad field is read as missing, so it never costs the message it came in. */
function worn(place: PublicPlace) {
  return z
    .string()
    .refine((id) => fits(place, id))
    .optional()
    .catch(undefined);
}

/** Also takes the public part out of a stored choice: it drops every field it does not name. */
export const publicLoadoutSchema = z.object({
  back: worn("back"),
  material: worn("material"),
  frame: worn("frame"),
  title: worn("title"),
  plate: worn("plate"),
  medallion: worn("medallion"),
  banner: worn("banner"),
  slam: worn("slam"),
  victory: worn("victory"),
  entrance: worn("entrance"),
  vault: z.string().regex(VAULT_PATTERN).optional().catch(undefined),
  crest: z
    .object({ code: z.string().refine((code) => parseCrest(code) !== undefined), setting: z.literal(CREST_SETTINGS).catch(0) })
    .optional()
    .catch(undefined)
} satisfies Record<keyof PublicLoadout, z.ZodType>);

// ---- a player's choice ----

export type LoadoutError = "not_an_object" | "unknown_field" | "wrong_item" | "not_owned";

export type LoadoutCheck =
  | { readonly ok: true; readonly loadout: LoadoutChoice }
  | { readonly ok: false; readonly error: LoadoutError };

const isObject = (raw: unknown): raw is Readonly<Record<string, unknown>> => typeof raw === "object" && raw !== null && !Array.isArray(raw);

/** Sorts a raw choice into what the player may wear and what is wrong with the rest. `before`: as in `checkLoadout`. */
function sortChoice(raw: unknown, owned: readonly string[], before?: unknown): { loadout: LoadoutChoice; errors: LoadoutError[] } {
  if (!isObject(raw)) {
    return { loadout: {}, errors: ["not_an_object"] };
  }
  const worn = isObject(before) ? before : {};
  const loadout: { [P in Place]?: string } = {};
  const errors: LoadoutError[] = [];
  for (const [field, id] of Object.entries(raw)) {
    if (!isPlace(field)) errors.push("unknown_field");
    else if (typeof id !== "string" || !fits(field, id)) errors.push("wrong_item");
    else if (owned.includes(id)) loadout[field] = id;
    else if (worn[field] !== id) errors.push("not_owned");
  }
  return { loadout, errors };
}

/** For reading a stored choice: whatever the player may not wear is left out. */
export function cleanLoadout(raw: unknown, owned: readonly string[]): LoadoutChoice {
  return sortChoice(raw, owned).loadout;
}

/**
 * For a choice about to be stored: one bad field refuses the whole of it. `before`: the choice stored now. What is worn
 * in it and is the player's no more, as when they have left a team, is left out: their page may not have heard of it yet.
 */
export function checkLoadout(raw: unknown, owned: readonly string[], before?: unknown): LoadoutCheck {
  const { loadout, errors } = sortChoice(raw, owned, before);
  const error = errors[0];
  return error === undefined ? { ok: true, loadout } : { ok: false, error };
}

// ---- the vault ----

const ENGRAVED_LEVELS = [1, 2, 3] as const satisfies readonly VaultLevel[];
const VAULT_TILES = getFullSet().map(tileKey);

/** The engravings owned; undefined when there are none. */
export function vaultString(owned: readonly string[]): string | undefined {
  const levels = vaultLevels(owned);
  return levels.some((level) => level > 0) ? levels.join("") : undefined;
}

export function vaultLevel(vault: string | undefined, tile: DominoTile): VaultLevel {
  if (vault === undefined || !VAULT_PATTERN.test(vault)) return 0;
  const digit = vault[VAULT_TILES.indexOf(tileKey(tile))];
  return ENGRAVED_LEVELS.find((level) => String(level) === digit) ?? 0;
}

/** Whether the player's trumps sparkle in Domino Poker: the reward for the set of trumps, seen by all who see the vault. */
export function trumpsSparkle(vault: string | undefined): boolean {
  return vaultSetDone("trumps", getFullSet().map((tile) => vaultLevel(vault, tile)));
}

// ---- in a list ----

/** What a list of players shows of a look: a row has room for no more. */
export type ListLook = Pick<PublicLoadout, "frame" | "title" | "plate">;

export const listLookSchema = publicLoadoutSchema.pick({ frame: true, title: true, plate: true });

/** The part of a look that lists show. */
export function listLook(loadout: PublicLoadout): ListLook {
  return listLookSchema.parse(loadout);
}
