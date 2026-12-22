import type { ShopMessages } from "./types";

export const it = {
  tabTiles: "Tessere",
  tabIdentity: "Identità",
  tabTable: "Tavolo",
  tabAdvisor: "Consigliere",
  tabClub: "Club",

  sectionVault: "Caveau",
  sectionMaterials: "Materiali",
  sectionBacks: "Dorsi",
  sectionFrames: "Cornici",
  sectionTitles: "Titoli",
  sectionNameplates: "Targhette",
  sectionBanners: "Banner",
  sectionThemes: "Temi",
  sectionEmblems: "Emblemi",
  sectionSlams: "Impatti",
  sectionVictories: "Vittorie",
  sectionSounds: "Suoni",
  sectionStickers: "Adesivi"
} as const satisfies ShopMessages;
