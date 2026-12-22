import type { ShopMessages } from "./types";

export const fi = {
  tabTiles: "Laatat",
  tabIdentity: "Profiili",
  tabTable: "Pöytä",
  tabAdvisor: "Neuvoja",
  tabClub: "Klubi",

  sectionVault: "Holvi",
  sectionMaterials: "Materiaalit",
  sectionBacks: "Selkäpuolet",
  sectionFrames: "Kehykset",
  sectionTitles: "Tittelit",
  sectionNameplates: "Nimikyltit",
  sectionBanners: "Bannerit",
  sectionThemes: "Teemat",
  sectionEmblems: "Tunnukset",
  sectionSlams: "Iskut",
  sectionVictories: "Voitot",
  sectionSounds: "Äänet",
  sectionStickers: "Tarrat"
} as const satisfies ShopMessages;
