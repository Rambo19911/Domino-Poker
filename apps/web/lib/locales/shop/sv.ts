import type { ShopMessages } from "./types";

export const sv = {
  tabTiles: "Brickor",
  tabIdentity: "Identitet",
  tabTable: "Bord",
  tabAdvisor: "Rådgivare",
  tabClub: "Klubb",

  sectionVault: "Valv",
  sectionMaterials: "Material",
  sectionBacks: "Baksidor",
  sectionFrames: "Ramar",
  sectionTitles: "Titlar",
  sectionNameplates: "Namnskyltar",
  sectionBanners: "Banderoller",
  sectionThemes: "Teman",
  sectionEmblems: "Emblem",
  sectionSlams: "Smällar",
  sectionVictories: "Segrar",
  sectionSounds: "Ljud",
  sectionStickers: "Klistermärken"
} as const satisfies ShopMessages;
