import type { ParcelsMessages } from "./types";

export const lt = {
  openReward: "Atidarykite apdovanojimą: {what}",
  dailyTask: "Dienos užduotis",
  dailyTasks: {
    one: "{count} dienos užduotis",
    few: "{count} dienos užduotys",
    other: "{count} dienos užduočių"
  },
  weeklyTask: "Savaitės užduotis",
  bossTask: "Laimėta Boss Arena režime",
  later: "Vėliau",
  purseFull: "Piniginė pilna. Apdovanojimas jūsų palauks.",
  newTitle: "Naujas titulas",
  newFrame: "Naujas rėmelis",
  newTrophy: "Naujas trofėjus",
  newEmblem: "Nauja stalo emblema",
  invitedBy: "{name} jus pakvietė",
  fiveGames: "Sužaidėte pirmąsias penkias partijas",
  crystalLevel: "Jūsų kristalas pasiekė {level} lygį",
  whileMember: "Jūsų, kol esate komandoje „{team}“"
} as const satisfies ParcelsMessages;
