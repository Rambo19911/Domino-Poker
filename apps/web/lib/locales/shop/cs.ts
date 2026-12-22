import type { ShopMessages } from "./types";

export const cs = {
  tabTiles: "Kameny",
  tabIdentity: "Identita",
  tabTable: "Stůl",
  tabAdvisor: "Rádce",
  tabClub: "Klub",

  sectionVault: "Trezor",
  sectionMaterials: "Materiály",
  sectionBacks: "Ruby",
  sectionFrames: "Rámečky",
  sectionTitles: "Tituly",
  sectionNameplates: "Jmenovky",
  sectionBanners: "Bannery",
  sectionThemes: "Motivy",
  sectionEmblems: "Emblémy",
  sectionSlams: "Údery",
  sectionVictories: "Vítězství",
  sectionSounds: "Zvuky",
  sectionStickers: "Samolepky"
} as const satisfies ShopMessages;
