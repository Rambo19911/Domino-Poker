import type { PublicLoadout } from "@domino-poker/shared";
import type { ComponentPropsWithoutRef } from "react";

import { lookName, stillOf } from "../lib/store/shopArt";

/** The nameplate worn, as the stylesheet knows it (`data-plate`); undefined for none, or one this version does not know. */
export function plateOf(loadout: PublicLoadout | undefined): string | undefined {
  return lookName("nameplate", loadout?.plate);
}

/** The nameplate to draw: none for one that the game does not draw yet, and the name stands as it does without. */
export function drawnPlate(loadout: PublicLoadout | undefined): string | undefined {
  return loadout?.plate === undefined || stillOf(loadout.plate) !== undefined ? undefined : plateOf(loadout);
}

/** How much of a nameplate there is room for: all of it behind the name, or in a list a stripe of its colour. */
const VARIANTS = { full: "plateBox plate", compact: "plateStripe" } as const;

type Tag = "span" | "strong" | "div" | "dt" | "h2";

/**
 * A player's name with the nameplate they wear, anywhere but on their avatar (`PlayerAvatar`).
 * The element is the name's own, and the plate takes no room: the name stands where it does
 * without one, and without one nothing of the element differs.
 */
export function PlayerName({ as: Element = "span", variant, loadout, className, ...rest }: ComponentPropsWithoutRef<"span"> & {
  readonly as?: Tag;
  readonly variant: keyof typeof VARIANTS;
  /** What the player wears. */
  readonly loadout: PublicLoadout | undefined;
}) {
  const plate = drawnPlate(loadout);
  return <Element {...rest} className={[className, plate && VARIANTS[variant]].filter(Boolean).join(" ") || undefined} data-plate={plate} />;
}
