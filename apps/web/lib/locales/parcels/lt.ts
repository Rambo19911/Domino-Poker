import type { ParcelsMessages } from "./types";

export const lt = {
  openReward: "Atidarykite apdovanojimą: {what}",
  dailyTask: "Dienos užduotis",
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
  whileMember: "Jūsų, kol esate komandoje „{team}“",

  leagueWeek: "Savaitės lyga, {level} lygis: {done} iš {days} dienų"
} as const satisfies ParcelsMessages;
