import type { ParcelsMessages } from "./types";

export const uk = {
  openReward: "Відкрити нагороду: {what}",
  dailyTask: "Щоденне завдання",
  dailyTasks: {
    one: "{count} щоденне завдання",
    few: "{count} щоденні завдання",
    many: "{count} щоденних завдань",
    other: "{count} щоденних завдань"
  },
  weeklyTask: "Щотижневе завдання",
  bossTask: "Виграно в Boss Arena",
  later: "Пізніше",
  purseFull: "Гаманець повний. Нагорода зачекає на вас.",
  newTitle: "Новий титул",
  newFrame: "Нова рамка",
  newTrophy: "Новий трофей",
  newEmblem: "Нова емблема столу",
  invitedBy: "Запрошення від {name}",
  fiveGames: "Ви зіграли перші п'ять партій",
  crystalLevel: "Ваш кристал досяг рівня {level}",
  whileMember: "Належить вам, поки ви в команді «{team}»"
} as const satisfies ParcelsMessages;
