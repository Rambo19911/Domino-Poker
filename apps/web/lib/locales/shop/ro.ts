import type { ShopMessages } from "./types";

export const ro = {
  tabTiles: "Piese",
  tabIdentity: "Identitate",
  tabTable: "Masă",
  tabAdvisor: "Consilier",
  tabClub: "Club",

  sectionVault: "Tezaur",
  sectionMaterials: "Materiale",
  sectionBacks: "Reversuri",
  sectionFrames: "Rame",
  sectionTitles: "Titluri",
  sectionNameplates: "Plăcuțe",
  sectionBanners: "Bannere",
  sectionThemes: "Teme",
  sectionEmblems: "Embleme",
  sectionSlams: "Lovituri",
  sectionVictories: "Victorii",
  sectionSounds: "Sunete",
  sectionStickers: "Stickere"
} as const satisfies ShopMessages;
