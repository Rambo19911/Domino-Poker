import type { DailyMessages } from "./types";

export const uk = {
  dailyTitle: "Щоденні нагороди",
  dailyTabs: "Розділи вікна",
  dailyTabTasks: "Завдання",
  dailyTabWheel: "Колесо",
  dailyTabTree: "Дерево",
  dailyTabPuzzles: "Задачі",
  dailyWaits: "тут на вас щось чекає",
  wheelReady: {
    one: "{count} оберт готовий",
    few: "{count} оберти готові",
    many: "{count} обертів готово",
    other: "{count} обертів готово"
  },
  wheelNone: "Зіграйте, щоб отримати оберт",
  wheelDone: "Усі сьогоднішні оберти використано",
  wheelRule: "Завершіть партію — з перемогою чи поразкою — і отримайте безкоштовний оберт. До {spins} на день. Слоти, тренувальні піраміди та задачі не зараховуються.",
  wheelSpin: "Обертати",
  wheelSkip: "Пропустити",
  wheelPlay: "Зіграти партію",
  wheelTomorrow: "Повертайтеся завтра",
  wheelGolden: "Золотий оберт",
  wheelGoldenTitle: "Ваш золотий оберт",
  wheelGoldenReady: "Золотий оберт готовий",
  wheelGoldenIn: {
    one: "Ще {count} день з обертом до золотого оберту",
    few: "Ще {count} дні з обертом до золотого оберту",
    many: "Ще {count} днів з обертом до золотого оберту",
    other: "Ще {count} днів з обертом до золотого оберту"
  },
  wheelRingOpens: "Кільце відкривається",
  wheelRing: "КІЛЬЦЕ",
  wheelRespin: "+{coins} монет і новий оберт",
  wheelOdds: "Усі {fields} секторів мають однаковий шанс: 1 із {fields}. Стрілки дають {coins} монет і новий оберт.",
  wheelRingOdds: "0-0 відкриває кільце: {prizes}, шанс 1 із {fields} для кожного. У середньому оберт дає {average} монет.",
  wheelGoldenOdds: "Кільце: {prizes}, шанс 1 із {fields} для кожного. У середньому воно дає {average} монет.",
  wheelReset: "Нові оберти через {time}",
  wheelLate: "Учорашні оберти: використайте протягом {time}",
  wheelMarks: "Оберти сьогодні: готово {ready}, використано {used}, максимум {spins}",
  wheelError: "Зараз не вдалося зробити оберт. Спробуйте ще раз.",
  dailyGoal: {
    one: "Виграй партію з {count} раундом ({difficulty})",
    few: "Виграй партію з {count} раундами ({difficulty})",
    many: "Виграй партію з {count} раундами ({difficulty})",
    other: "Виграй партію з {count} раунду ({difficulty})"
  },
  weeklyGoalMp: {
    one: "Зіграй і заверши {count} багатокористувацьку партію",
    few: "Зіграй і заверши {count} багатокористувацькі партії",
    many: "Зіграй і заверши {count} багатокористувацьких партій",
    other: "Зіграй і заверши {count} багатокористувацької партії"
  },
  weeklyGoalWinEpic: {
    one: "Виграй {count} партію з {rounds} раундами на рівні Epic",
    few: "Виграй {count} партії з {rounds} раундами на рівні Epic",
    many: "Виграй {count} партій з {rounds} раундами на рівні Epic",
    other: "Виграй {count} партії з {rounds} раундами на рівні Epic"
  }
} as const satisfies DailyMessages;
