import type { ShopMessages } from "./types";

export const no = {
  tabTiles: "Brikker",
  tabIdentity: "Identitet",
  tabTable: "Bord",
  tabAdvisor: "Rådgiver",
  tabClub: "Klubb",

  sectionVault: "Hvelv",
  sectionMaterials: "Materialer",
  sectionBacks: "Baksider",
  sectionFrames: "Rammer",
  sectionTitles: "Titler",
  sectionNameplates: "Navneskilt",
  sectionBanners: "Bannere",
  sectionThemes: "Temaer",
  sectionEmblems: "Emblemer",
  sectionSlams: "Nedslag",
  sectionVictories: "Seire",
  sectionSounds: "Lyder",
  sectionStickers: "Klistremerker"
} as const satisfies ShopMessages;
