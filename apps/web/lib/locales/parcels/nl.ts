import type { ParcelsMessages } from "./types";

export const nl = {
  openReward: "Open je beloning: {what}",
  dailyTask: "Dagelijkse taak",
  dailyTasks: {
    one: "{count} dagelijkse taak",
    other: "{count} dagelijkse taken"
  },
  weeklyTask: "Wekelijkse taak",
  bossTask: "Gewonnen in de Boss Arena",
  later: "Later",
  purseFull: "Je beurs is vol. Dit blijft op je wachten.",
  newTitle: "Nieuwe titel",
  newFrame: "Nieuw kader",
  newTrophy: "Nieuwe trofee",
  newEmblem: "Nieuw tafelembleem",
  invitedBy: "{name} heeft je uitgenodigd",
  fiveGames: "Je hebt je eerste vijf potjes gespeeld",
  crystalLevel: "Jullie kristal heeft level {level} bereikt",
  whileMember: "Van jou zolang je bij {team} zit"
} as const satisfies ParcelsMessages;
