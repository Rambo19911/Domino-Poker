import type { ParcelsMessages } from "./types";

export const cs = {
  openReward: "Otevřete svou odměnu: {what}",
  dailyTask: "Denní úkol",
  weeklyTask: "Týdenní úkol",
  bossTask: "Výhra v Boss Areně",
  later: "Později",
  purseFull: "Váš měšec je plný. Odměna na vás počká.",
  newTitle: "Nový titul",
  newFrame: "Nový rámeček",
  newTrophy: "Nová trofej",
  newEmblem: "Nový emblém na stůl",
  invitedBy: "Pozvání od hráče {name}",
  fiveGames: "Máte za sebou prvních pět her",
  crystalLevel: "Váš krystal dosáhl úrovně {level}",
  whileMember: "Patří vám, dokud jste v týmu {team}",

  leagueWeek: "Týdenní liga, úroveň {level}: {done} z {days} dní"
} as const satisfies ParcelsMessages;
