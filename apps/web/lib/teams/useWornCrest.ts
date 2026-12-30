"use client";

import type { PublicLoadout, WornCrest } from "@domino-poker/shared";

import { useSwitches } from "../switches/useSwitches";

/**
 * The crest of the team of who wears this look. Whatever shows it, on a player or on what they wear, asks here, and then
 * for its picture (`wornCrestAddress`) or its parts (`wornCrestLayers`). `null`: they are in no team, or in one whose crest
 * this page cannot read, or Teams is switched off, which a look read before that does not know. What is worn stays then,
 * and is drawn whole without a crest.
 *
 * Every message of a table brings a new object: an effect goes by its `code`.
 */
export function useWornCrest(look: PublicLoadout | undefined): WornCrest | null {
  const isOn = useSwitches().isOn("teams");
  return (isOn && look?.crest) || null;
}
