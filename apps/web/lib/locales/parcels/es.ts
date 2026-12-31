import type { ParcelsMessages } from "./types";

export const es = {
  openReward: "Abre tu recompensa: {what}",
  dailyTask: "Tarea diaria",
  weeklyTask: "Tarea semanal",
  bossTask: "Ganado en Boss Arena",
  later: "Más tarde",
  purseFull: "Tu monedero está lleno. Aquí te espera.",
  newTitle: "Nuevo título",
  newFrame: "Nuevo marco",
  newTrophy: "Nuevo trofeo",
  newEmblem: "Nuevo emblema de mesa",
  invitedBy: "{name} te invitó",
  fiveGames: "Jugaste tus primeras cinco partidas",
  crystalLevel: "Tu cristal llegó al nivel {level}",
  whileMember: "Tuyo mientras estés en {team}",

  leagueWeek: "Liga semanal, nivel {level}: {done} de {days} días"
} as const satisfies ParcelsMessages;
