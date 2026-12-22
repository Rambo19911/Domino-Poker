import type { ShopMessages } from "./types";

export const da = {
  tabTiles: "Brikker",
  tabIdentity: "Identitet",
  tabTable: "Bord",
  tabAdvisor: "Rådgiver",
  tabClub: "Klub",

  sectionVault: "Skatkammer",
  sectionMaterials: "Materialer",
  sectionBacks: "Bagsider",
  sectionFrames: "Rammer",
  sectionTitles: "Titler",
  sectionNameplates: "Navneskilte",
  sectionBanners: "Bannere",
  sectionThemes: "Temaer",
  sectionEmblems: "Emblemer",
  sectionSlams: "Slag",
  sectionVictories: "Sejre",
  sectionSounds: "Lyde",
  sectionStickers: "Klistermærker"
} as const satisfies ShopMessages;
