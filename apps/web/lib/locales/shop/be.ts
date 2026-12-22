import type { ShopMessages } from "./types";

export const be = {
  tabTiles: "Косткі",
  tabIdentity: "Вобраз",
  tabTable: "Стол",
  tabAdvisor: "Дарадца",
  tabClub: "Клуб",

  sectionVault: "Скарбніца",
  sectionMaterials: "Матэрыялы",
  sectionBacks: "Кашулі",
  sectionFrames: "Рамкі",
  sectionTitles: "Тытулы",
  sectionNameplates: "Таблічкі",
  sectionBanners: "Банеры",
  sectionThemes: "Тэмы",
  sectionEmblems: "Эмблемы",
  sectionSlams: "Удары",
  sectionVictories: "Перамогі",
  sectionSounds: "Гукі",
  sectionStickers: "Налепкі"
} as const satisfies ShopMessages;
