import { STORE_CATALOG, type StoreItem, type StoreItemKind } from "@domino-poker/shared";

import type { ShopMessages } from "../locales/shop/types";

export type ShopTabId = "tiles" | "identity" | "table" | "advisor" | "club";

interface ShopSection {
  /** A section holds the items of one kind, and is known by it. */
  readonly kind: StoreItemKind;
  /** Null: the tab has only this one, so no name tells it from others. */
  readonly label: keyof ShopMessages | null;
}

interface ShopTab<Section = ShopSection> {
  readonly id: ShopTabId;
  readonly label: keyof ShopMessages;
  readonly sections: readonly Section[];
}

/** Where in the store an item of each kind lies, in the order the player sees. */
export const SHOP_TABS: readonly ShopTab[] = [
  { id: "tiles", label: "tabTiles", sections: [
    { kind: "vault_tier", label: "sectionVault" },
    { kind: "tile_material", label: "sectionMaterials" },
    { kind: "tile_back", label: "sectionBacks" }
  ] },
  { id: "identity", label: "tabIdentity", sections: [
    { kind: "avatar_frame", label: "sectionFrames" },
    { kind: "title", label: "sectionTitles" },
    { kind: "nameplate", label: "sectionNameplates" },
    { kind: "banner", label: "sectionBanners" }
  ] },
  { id: "table", label: "tabTable", sections: [
    { kind: "theme", label: "sectionThemes" },
    { kind: "medallion", label: "sectionEmblems" },
    { kind: "slam_fx", label: "sectionSlams" },
    { kind: "victory_fx", label: "sectionVictories" },
    { kind: "sound_pack", label: "sectionSounds" },
    { kind: "sticker_pack", label: "sectionStickers" }
  ] },
  { id: "advisor", label: "tabAdvisor", sections: [{ kind: "bot_assistant", label: null }] },
  // The season's collection repeats items of other tabs, so no kind is at home here.
  { id: "club", label: "tabClub", sections: [] }
];

/** What the store shows. Themes are still bought in the profile. */
export const SHOP_ITEMS: readonly StoreItem[] = STORE_CATALOG.filter(
  (item) => item.hidden !== true && item.kind !== "theme"
);

export interface FilledSection extends ShopSection {
  readonly items: readonly StoreItem[];
}

/** The tabs and sections that have something to show. */
export function filledTabs(items: readonly StoreItem[]): readonly ShopTab<FilledSection>[] {
  return SHOP_TABS.map((tab) => ({
    ...tab,
    sections: tab.sections
      .map((section) => ({ ...section, items: items.filter((item) => item.kind === section.kind) }))
      .filter((section) => section.items.length > 0)
  })).filter((tab) => tab.sections.length > 0);
}
