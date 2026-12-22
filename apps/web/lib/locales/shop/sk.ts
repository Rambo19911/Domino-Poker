import type { ShopMessages } from "./types";

export const sk = {
  tabTiles: "Kamene",
  tabIdentity: "Identita",
  tabTable: "Stôl",
  tabAdvisor: "Poradca",
  tabClub: "Klub",

  sectionVault: "Trezor",
  sectionMaterials: "Materiály",
  sectionBacks: "Ruby",
  sectionFrames: "Rámiky",
  sectionTitles: "Tituly",
  sectionNameplates: "Menovky",
  sectionBanners: "Bannery",
  sectionThemes: "Témy",
  sectionEmblems: "Emblémy",
  sectionSlams: "Údery",
  sectionVictories: "Víťazstvá",
  sectionSounds: "Zvuky",
  sectionStickers: "Nálepky"
} as const satisfies ShopMessages;
