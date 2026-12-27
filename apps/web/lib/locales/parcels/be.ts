import type { ParcelsMessages } from "./types";

export const be = {
  openReward: "Адкрыйце сваю ўзнагароду: {what}",
  dailyTask: "Штодзённае заданне",
  dailyTasks: {
    one: "{count} штодзённае заданне",
    few: "{count} штодзённыя заданні",
    many: "{count} штодзённых заданняў",
    other: "{count} штодзённых заданняў"
  },
  weeklyTask: "Штотыднёвае заданне",
  bossTask: "Выйграна ў Boss Arena",
  later: "Пазней",
  purseFull: "Ваш гаманец поўны. Узнагарода пачакае вас.",
  newTitle: "Новы тытул",
  newFrame: "Новая рамка",
  newTrophy: "Новы трафей",
  newEmblem: "Новая эмблема стала",
  invitedBy: "Запрашэнне ад {name}",
  fiveGames: "Вы згулялі першыя пяць партый",
  crystalLevel: "Ваш крышталь дасягнуў узроўню {level}",
  whileMember: "Застаецца з вамі, пакуль вы ў {team}"
} as const satisfies ParcelsMessages;
