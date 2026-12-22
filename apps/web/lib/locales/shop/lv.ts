import type { ShopMessages } from "./types";

export const lv = {
  tabTiles: "Kauliņi",
  tabIdentity: "Identitāte",
  tabTable: "Galds",
  tabAdvisor: "Padomnieks",
  tabClub: "Klubs",

  sectionVault: "Seifs",
  sectionMaterials: "Materiāli",
  sectionBacks: "Muguriņas",
  sectionFrames: "Rāmji",
  sectionTitles: "Tituli",
  sectionNameplates: "Plāksnītes",
  sectionBanners: "Baneri",
  sectionThemes: "Tēmas",
  sectionEmblems: "Emblēmas",
  sectionSlams: "Triecieni",
  sectionVictories: "Uzvaras",
  sectionSounds: "Skaņas",
  sectionStickers: "Uzlīmes"
} as const satisfies ShopMessages;
