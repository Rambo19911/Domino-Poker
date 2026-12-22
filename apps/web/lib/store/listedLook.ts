import { listLookSchema, type ListLook } from "@domino-poker/shared";

const look = listLookSchema.optional().catch(undefined);

/**
 * What a player in a list wears, without what this version does not know. For the
 * lists that come unchecked: their rows' looks are read through here.
 */
export function listedLook(row: { readonly loadout?: unknown }): ListLook | undefined {
  return look.parse(row.loadout);
}
