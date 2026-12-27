import type { ParcelsMessages } from "./types";

export const sk = {
  openReward: "Otvorte si odmenu: {what}",
  dailyTask: "Denná úloha",
  dailyTasks: {
    one: "{count} denná úloha",
    few: "{count} denné úlohy",
    other: "{count} denných úloh"
  },
  weeklyTask: "Týždenná úloha",
  bossTask: "Vyhraté v Boss Arene",
  later: "Neskôr",
  purseFull: "Váš mešec je plný. Počká to na vás.",
  newTitle: "Nový titul",
  newFrame: "Nový rámik",
  newTrophy: "Nová trofej",
  newEmblem: "Nový emblém na stôl",
  invitedBy: "Pozvanie od hráča {name}",
  fiveGames: "Odohrali ste prvých päť hier",
  crystalLevel: "Váš kryštál dosiahol úroveň {level}",
  whileMember: "Patrí vám, kým ste v tíme {team}"
} as const satisfies ParcelsMessages;
