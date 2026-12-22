import type { ShopMessages } from "./types";

export const et = {
  tabTiles: "Kivid",
  tabIdentity: "Identiteet",
  tabTable: "Laud",
  tabAdvisor: "Nõuandja",
  tabClub: "Klubi",

  sectionVault: "Varakamber",
  sectionMaterials: "Materjalid",
  sectionBacks: "Tagaküljed",
  sectionFrames: "Raamid",
  sectionTitles: "Tiitlid",
  sectionNameplates: "Nimesildid",
  sectionBanners: "Bännerid",
  sectionThemes: "Teemad",
  sectionEmblems: "Embleemid",
  sectionSlams: "Löögid",
  sectionVictories: "Võidud",
  sectionSounds: "Helid",
  sectionStickers: "Kleepsud"
} as const satisfies ShopMessages;
