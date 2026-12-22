import type { ShopMessages } from "./types";

export const nl = {
  tabTiles: "Stenen",
  tabIdentity: "Identiteit",
  tabTable: "Tafel",
  tabAdvisor: "Adviseur",
  tabClub: "Club",

  sectionVault: "Kluis",
  sectionMaterials: "Materialen",
  sectionBacks: "Achterkanten",
  sectionFrames: "Kaders",
  sectionTitles: "Titels",
  sectionNameplates: "Naamplaatjes",
  sectionBanners: "Banners",
  sectionThemes: "Thema's",
  sectionEmblems: "Emblemen",
  sectionSlams: "Inslagen",
  sectionVictories: "Overwinningen",
  sectionSounds: "Geluiden",
  sectionStickers: "Stickers"
} as const satisfies ShopMessages;
