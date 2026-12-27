import type { ParcelsMessages } from "./types";

export const fr = {
  openReward: "Ouvrir votre récompense : {what}",
  dailyTask: "Tâche quotidienne",
  dailyTasks: {
    one: "{count} tâche quotidienne",
    other: "{count} tâches quotidiennes"
  },
  weeklyTask: "Tâche hebdomadaire",
  bossTask: "Gagné dans la Boss Arena",
  later: "Plus tard",
  purseFull: "Votre bourse est pleine. Votre récompense vous attend.",
  newTitle: "Nouveau titre",
  newFrame: "Nouveau cadre",
  newTrophy: "Nouveau trophée",
  newEmblem: "Nouvel emblème de table",
  invitedBy: "{name} vous a invité",
  fiveGames: "Vous avez joué vos cinq premières parties",
  crystalLevel: "Votre cristal a atteint le niveau {level}",
  whileMember: "À vous tant que vous êtes membre de {team}"
} as const satisfies ParcelsMessages;
