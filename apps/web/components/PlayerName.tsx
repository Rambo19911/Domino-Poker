import { getStoreItem, type PublicLoadout } from "@domino-poker/shared";
import type { ComponentPropsWithoutRef } from "react";

/** The nameplate worn, as the stylesheet knows it (`data-plate`); undefined for none, or one this version does not know. */
export function plateOf(loadout: PublicLoadout | undefined): string | undefined {
  const item = loadout?.plate === undefined ? undefined : getStoreItem(loadout.plate);
  return item?.kind === "nameplate" ? item.id.slice(item.id.indexOf(".") + 1) : undefined;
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
  const plate = plateOf(loadout);
  return <Element {...rest} className={[className, plate && VARIANTS[variant]].filter(Boolean).join(" ") || undefined} data-plate={plate} />;
}
