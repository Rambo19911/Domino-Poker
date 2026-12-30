import { CRYSTAL_BONUSES, crystalBonus, SEASON_SETS, STORE_CATALOG, type SeasonId, type StoreItem, type StoreItemKind } from "@domino-poker/shared";

import type { ShopMessages } from "../locales/shop/types";
import { comingSoon, type Shopper } from "./itemState";
import { seasonOffer, type SeasonOffer } from "./seasonOffer";

export type ShopTabId = "tiles" | "identity" | "table" | "advisor" | "club";

interface ShopSection {
  /** A section holds the items of one kind, and is known by it. */
  readonly kind: StoreItemKind;
  /** Null: the tab has only this one, so no name tells it from others. */
  readonly label: keyof ShopMessages | null;
  /** What an item of this kind is for. Null: the kind has a panel of its own, or each of its items words of its own. */
  readonly about: keyof ShopMessages | null;
}

interface ShopTab<Section = ShopSection> {
  readonly id: ShopTabId;
  readonly label: keyof ShopMessages;
  readonly sections: readonly Section[];
}

/** Where in the store an item of each kind lies, in the order the player sees. */
export const SHOP_TABS: readonly ShopTab[] = [
  { id: "tiles", label: "tabTiles", sections: [
    { kind: "vault_tier", label: "sectionVault", about: null },
    { kind: "tile_material", label: "sectionMaterials", about: "aboutMaterials" },
    { kind: "tile_back", label: "sectionBacks", about: "aboutBacks" }
  ] },
  { id: "identity", label: "tabIdentity", sections: [
    { kind: "avatar_frame", label: "sectionFrames", about: "aboutFrames" },
    { kind: "title", label: "sectionTitles", about: "aboutTitles" },
    { kind: "nameplate", label: "sectionNameplates", about: "aboutNameplates" },
    { kind: "banner", label: "sectionBanners", about: "aboutBanners" }
  ] },
  { id: "table", label: "tabTable", sections: [
    { kind: "theme", label: "sectionThemes", about: "aboutThemes" },
    { kind: "medallion", label: "sectionEmblems", about: "aboutEmblems" },
    { kind: "slam_fx", label: "sectionSlams", about: "aboutSlams" },
    { kind: "victory_fx", label: "sectionVictories", about: "aboutVictories" },
    { kind: "entrance", label: "sectionEntrances", about: "aboutEntrances" },
    { kind: "sound_pack", label: "sectionSounds", about: "aboutSounds" },
    { kind: "sticker_pack", label: "sectionStickers", about: "aboutStickers" },
    { kind: "eye", label: "sectionEye", about: "aboutEye" }
  ] },
  { id: "advisor", label: "tabAdvisor", sections: [{ kind: "bot_assistant", label: null, about: null }] },
  // The season's collection repeats items of other tabs, so no kind is at home here.
  { id: "club", label: "tabClub", sections: [] }
];

/** What an item is for, where that is not what its whole kind is for. */
const ITEM_ABOUTS: ReadonlyMap<string, keyof ShopMessages> = new Map([
  ["reward.emblem.crest-hologram", "aboutHologram"],
  ["slam.lightning", "aboutLightning"],
  ["bot.sage.apprentice", "aboutSage1"],
  ["bot.sage.tactician", "aboutSage2"],
  ["bot.sage.the-sage", "aboutSage3"],
  ["bot.sage.match-analyst", "aboutSage4"],
  ["bot.sage.grandmaster-lab", "aboutSage5"]
]);

/** The words for what an item is for, or the standard look of its kind (null). */
export function aboutOf(kind: StoreItemKind, item: StoreItem | null): keyof ShopMessages | undefined {
  // Every other standard is a look.
  if (item === null && kind !== "sound_pack") return "aboutDefault";
  return ITEM_ABOUTS.get(item?.id ?? "") ?? sectionOf(kind)?.about ?? undefined;
}

function sectionOf(kind: StoreItemKind): ShopSection | undefined {
  return SHOP_TABS.flatMap((tab) => tab.sections).find((section) => section.kind === kind);
}

/** What the section of a kind is called; undefined where it is the only one of its tab, and has no name. */
export function sectionLabel(kind: StoreItemKind): keyof ShopMessages | undefined {
  return sectionOf(kind)?.label ?? undefined;
}

/** What is on sale, and the levels of the Sage still to come. */
export const SHOP_ITEMS: readonly StoreItem[] = STORE_CATALOG.filter(
  (item) => (item.hidden !== true || comingSoon(item)) && item.retired !== true
);

/** What the store shows: what is on sale, and what the crystal of a team opens, for all to try. */
export const SHOP_GOODS: readonly StoreItem[] = [...SHOP_ITEMS, ...CRYSTAL_BONUSES];

export interface FilledSection extends ShopSection {
  readonly items: readonly StoreItem[];
}

export function collectionOf(items: readonly StoreItem[], season: SeasonId | undefined): readonly StoreItem[] {
  return season === undefined ? [] : items.filter((item) => item.season === season);
}

/**
 * What is shown among the items of its kind: of the seasons' goods those of `season`, and
 * the player's own all year. The one looked at stays when its season ends, and says so.
 * `areTeamsOn`: false, and what the crystal of a team opens is shown only to who has it.
 */
export function onShow(items: readonly StoreItem[], { season, owned, pickedId, areTeamsOn = true }: {
  readonly season: SeasonId | undefined;
  readonly owned: readonly string[] | null;
  readonly pickedId: string | undefined;
  readonly areTeamsOn?: boolean;
}): readonly StoreItem[] {
  const isOffered = ({ id, season: its }: StoreItem): boolean => (its === undefined || its === season || id === pickedId) && (areTeamsOn || crystalBonus(id) === undefined);
  return items.filter((item) => isOffered(item) || owned?.includes(item.id) === true);
}

/** A season's whole collection where it is shown. */
export interface SetOnShow extends SeasonOffer {
  readonly season: SeasonId;
}

/**
 * The seasons' whole collections that are shown, each as the look it brings: the one on sale, and all
 * year those of which the player has a part. As with a single one of the goods, the one looked at stays.
 * `ready`: the seasons whose look is ready.
 */
export function setsOnShow(shopper: Shopper, ready: readonly SeasonId[], pickedId: string | undefined): readonly SetOnShow[] {
  return ready.flatMap((season) => {
    const offer = seasonOffer(season, shopper, ready);
    const isShown = offer !== null && (season === shopper.season || offer.set.have > 0 || offer.item.id === pickedId);
    return isShown ? [{ ...offer, season }] : [];
  });
}

/** The collection that an item is one of the goods of, while something of it is missing. */
export function toCompleteWith(item: StoreItem | null, sets: readonly SetOnShow[]): SetOnShow | undefined {
  return item === null ? undefined : sets.find(({ season, set }) => set.missing.length > 0 && SEASON_SETS[season].includes(item.id));
}

/** The tabs and sections that have something to show. `club`: there is a season's collection. */
export function filledTabs(items: readonly StoreItem[], club = false): readonly ShopTab<FilledSection>[] {
  return SHOP_TABS.map((tab) => ({
    ...tab,
    sections: tab.sections
      .map((section) => ({ ...section, items: items.filter((item) => item.kind === section.kind) }))
      .filter((section) => section.items.length > 0)
  })).filter((tab) => tab.sections.length > 0 || (club && tab.id === "club"));
}
