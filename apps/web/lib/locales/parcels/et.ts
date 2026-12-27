import type { ParcelsMessages } from "./types";

export const et = {
  openReward: "Ava oma auhind: {what}",
  dailyTask: "Päevaülesanne",
  dailyTasks: {
    one: "{count} päevaülesanne",
    other: "{count} päevaülesannet"
  },
  weeklyTask: "Nädalaülesanne",
  bossTask: "Võidetud Boss Arenas",
  later: "Hiljem",
  purseFull: "Su kukkur on täis. Auhind jääb sind ootama.",
  newTitle: "Uus tiitel",
  newFrame: "Uus raam",
  newTrophy: "Uus trofee",
  newEmblem: "Uus lauaembleem",
  invitedBy: "{name} kutsus sind",
  fiveGames: "Oled mänginud oma esimesed viis mängu",
  crystalLevel: "Teie kristall jõudis {level}. tasemele",
  whileMember: "Sinu oma, kuni oled tiimis {team}"
} as const satisfies ParcelsMessages;
