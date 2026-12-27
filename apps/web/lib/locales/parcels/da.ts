import type { ParcelsMessages } from "./types";

export const da = {
  openReward: "Åbn din belønning: {what}",
  dailyTask: "Daglig opgave",
  dailyTasks: {
    one: "{count} daglig opgave",
    other: "{count} daglige opgaver"
  },
  weeklyTask: "Ugentlig opgave",
  bossTask: "Vundet i Boss Arena",
  later: "Senere",
  purseFull: "Din møntpung er fuld. Belønningen venter på dig.",
  newTitle: "Ny titel",
  newFrame: "Ny ramme",
  newTrophy: "Nyt trofæ",
  newEmblem: "Nyt bordemblem",
  invitedBy: "{name} inviterede dig",
  fiveGames: "Du har spillet dine første fem spil",
  crystalLevel: "Jeres krystal nåede niveau {level}",
  whileMember: "Tilhører dig, så længe du er i {team}"
} as const satisfies ParcelsMessages;
