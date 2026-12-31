import type { ParcelsMessages } from "./types";

export const sv = {
  openReward: "Öppna din belöning: {what}",
  dailyTask: "Daglig uppgift",
  weeklyTask: "Veckouppgift",
  bossTask: "Vunnet i Boss Arena",
  later: "Senare",
  purseFull: "Din plånbok är full. Det här väntar på dig.",
  newTitle: "Ny titel",
  newFrame: "Ny ram",
  newTrophy: "Ny trofé",
  newEmblem: "Nytt bordsemblem",
  invitedBy: "{name} bjöd in dig",
  fiveGames: "Du har spelat dina fem första partier",
  crystalLevel: "Er kristall nådde nivå {level}",
  whileMember: "Tillhör dig så länge du är med i {team}",

  leagueWeek: "Veckoligan, nivå {level}: {done} av {days} dagar"
} as const satisfies ParcelsMessages;
