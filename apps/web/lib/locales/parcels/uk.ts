import type { ParcelsMessages } from "./types";

export const uk = {
  openReward: "Відкрити нагороду: {what}",
  dailyTask: "Щоденне завдання",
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
  whileMember: "Належить вам, поки ви в команді «{team}»",

  leagueWeek: "Тижнева ліга, рівень {level}: {done} з {days} днів"
} as const satisfies ParcelsMessages;
