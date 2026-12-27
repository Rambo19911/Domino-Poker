import type { ParcelsMessages } from "./types";

export const de = {
  openReward: "Öffne deine Belohnung: {what}",
  dailyTask: "Tagesaufgabe",
  dailyTasks: {
    one: "{count} Tagesaufgabe",
    other: "{count} Tagesaufgaben"
  },
  weeklyTask: "Wochenaufgabe",
  bossTask: "In der Boss Arena gewonnen",
  later: "Später",
  purseFull: "Dein Münzbeutel ist voll. Das wartet hier auf dich.",
  newTitle: "Neuer Titel",
  newFrame: "Neuer Rahmen",
  newTrophy: "Neue Trophäe",
  newEmblem: "Neues Tischemblem",
  invitedBy: "{name} hat dich eingeladen",
  fiveGames: "Du hast deine ersten fünf Partien gespielt",
  crystalLevel: "Euer Kristall hat Stufe {level} erreicht",
  whileMember: "Gehört dir, solange du bei {team} bist"
} as const satisfies ParcelsMessages;
