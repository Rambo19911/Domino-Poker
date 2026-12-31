import type { ParcelsMessages } from "./types";

export const sk = {
  openReward: "Otvorte si odmenu: {what}",
  dailyTask: "Denná úloha",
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
  whileMember: "Patrí vám, kým ste v tíme {team}",

  leagueWeek: "Týždenná liga, úroveň {level}: {done} z {days} dní"
} as const satisfies ParcelsMessages;
