import type { ParcelsMessages } from "./types";

export const it = {
  openReward: "Apri la tua ricompensa: {what}",
  dailyTask: "Missione giornaliera",
  dailyTasks: {
    one: "{count} missione giornaliera",
    other: "{count} missioni giornaliere"
  },
  weeklyTask: "Missione settimanale",
  bossTask: "Vittoria nella Boss Arena",
  later: "Più tardi",
  purseFull: "Il tuo portamonete è pieno. La ricompensa ti aspetta qui.",
  newTitle: "Nuovo titolo",
  newFrame: "Nuova cornice",
  newTrophy: "Nuovo trofeo",
  newEmblem: "Nuovo emblema del tavolo",
  invitedBy: "{name} ti ha invitato",
  fiveGames: "Hai giocato le tue prime cinque partite",
  crystalLevel: "Il vostro cristallo ha raggiunto il livello {level}",
  whileMember: "Resta con te finché fai parte di {team}"
} as const satisfies ParcelsMessages;
