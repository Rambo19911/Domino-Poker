import type { ParcelsMessages } from "./types";

export const cs = {
  openReward: "Otevřete svou odměnu: {what}",
  dailyTask: "Denní úkol",
  dailyTasks: {
    one: "{count} denní úkol",
    few: "{count} denní úkoly",
    other: "{count} denních úkolů"
  },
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
  whileMember: "Patří vám, dokud jste v týmu {team}"
} as const satisfies ParcelsMessages;
