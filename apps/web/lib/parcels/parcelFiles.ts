import { PARCEL_KINDS, type ParcelKind } from "./parcelKind";

/** Each wrapping is three still pictures, and only the code moves them: its body, its lid, and what is on the lid (bow, stone or crystals). */
export const PARCEL_PARTS = ["body", "lid", "top"] as const;
export type ParcelPart = (typeof PARCEL_PARTS)[number];

/** A part as grey relief. */
export const reliefPath = (kind: ParcelKind, part: ParcelPart): string => `/assets/parcels/${kind}-${part}.avif`;
/** Which place of the part takes which colour: red the cover, green the ribbon, blue the metal, black the stones. */
export const zonesPath = (kind: ParcelKind, part: ParcelPart): string => `/assets/parcels/${kind}-${part}-zones.webp`;
/** A coin in 24 turns, side by side. */
export const PARCEL_COIN = "/assets/parcels/coin.avif";

export const PARCEL_PICTURES: readonly string[] = [...PARCEL_KINDS.flatMap((kind) => PARCEL_PARTS.flatMap((part) => [reliefPath(kind, part), zonesPath(kind, part)])), PARCEL_COIN];
