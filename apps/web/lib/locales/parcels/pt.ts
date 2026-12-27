import type { ParcelsMessages } from "./types";

export const pt = {
  openReward: "Abre a tua recompensa: {what}",
  dailyTask: "Tarefa diária",
  dailyTasks: {
    one: "{count} tarefa diária",
    other: "{count} tarefas diárias"
  },
  weeklyTask: "Tarefa semanal",
  bossTask: "Ganho na Boss Arena",
  later: "Mais tarde",
  purseFull: "A tua bolsa está cheia. Fica à tua espera.",
  newTitle: "Novo título",
  newFrame: "Nova moldura",
  newTrophy: "Novo troféu",
  newEmblem: "Novo emblema de mesa",
  invitedBy: "{name} convidou-te",
  fiveGames: "Jogaste as tuas primeiras cinco partidas",
  crystalLevel: "O vosso cristal chegou ao nível {level}",
  whileMember: "Fica contigo enquanto estiveres na equipa {team}"
} as const satisfies ParcelsMessages;
