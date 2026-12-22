import type { ShopMessages } from "./types";

export const hu = {
  tabTiles: "Kövek",
  tabIdentity: "Profil",
  tabTable: "Asztal",
  tabAdvisor: "Tanácsadó",
  tabClub: "Klub",

  sectionVault: "Páncélterem",
  sectionMaterials: "Anyagok",
  sectionBacks: "Hátlapok",
  sectionFrames: "Keretek",
  sectionTitles: "Titulusok",
  sectionNameplates: "Névtáblák",
  sectionBanners: "Bannerek",
  sectionThemes: "Témák",
  sectionEmblems: "Emblémák",
  sectionSlams: "Lecsapások",
  sectionVictories: "Győzelmek",
  sectionSounds: "Hangok",
  sectionStickers: "Matricák"
} as const satisfies ShopMessages;
