import type { ParcelsMessages } from "./types";

export const ro = {
  openReward: "Deschide-ți recompensa: {what}",
  dailyTask: "Sarcină zilnică",
  dailyTasks: {
    one: "{count} sarcină zilnică",
    few: "{count} sarcini zilnice",
    other: "{count} de sarcini zilnice"
  },
  weeklyTask: "Sarcină săptămânală",
  bossTask: "Câștigat în Boss Arena",
  later: "Mai târziu",
  purseFull: "Portofelul tău e plin. Recompensa te așteaptă.",
  newTitle: "Titlu nou",
  newFrame: "Ramă nouă",
  newTrophy: "Trofeu nou",
  newEmblem: "Emblemă nouă de masă",
  invitedBy: "{name} te-a invitat",
  fiveGames: "Ai jucat primele tale cinci partide",
  crystalLevel: "Cristalul vostru a ajuns la nivelul {level}",
  whileMember: "Îți aparține cât timp ești în {team}"
} as const satisfies ParcelsMessages;
