import type { ShopMessages } from "./types";

export const lt = {
  tabTiles: "Kauliukai",
  tabIdentity: "Įvaizdis",
  tabTable: "Stalas",
  tabAdvisor: "Patarėjas",
  tabClub: "Klubas",

  sectionVault: "Saugykla",
  sectionMaterials: "Medžiagos",
  sectionBacks: "Nugarėlės",
  sectionFrames: "Rėmeliai",
  sectionTitles: "Titulai",
  sectionNameplates: "Vardinės lentelės",
  sectionBanners: "Viršeliai",
  sectionThemes: "Temos",
  sectionEmblems: "Emblemos",
  sectionSlams: "Smūgiai",
  sectionVictories: "Pergalės",
  sectionSounds: "Garsai",
  sectionStickers: "Lipdukai"
} as const satisfies ShopMessages;
