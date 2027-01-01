import type { DailyMessages } from "./types";

export const be = {
  dailyTitle: "Штодзённыя ўзнагароды",
  dailyTabs: "Раздзелы акна",
  dailyTabTasks: "Заданні",
  dailyTabWheel: "Кола",
  dailyTabTree: "Дрэва",
  dailyTabPuzzles: "Задачы",
  dailyWaits: "тут нешта чакае",
  wheelReady: {
    one: "{count} кручэнне гатова",
    few: "{count} кручэнні гатовы",
    many: "{count} кручэнняў гатова",
    other: "{count} кручэнняў гатова"
  },
  wheelNone: "Згуляйце, каб атрымаць кручэнне",
  wheelDone: "Усе кручэнні на сёння выкарыстаны",
  wheelRule: "Завяршыце партыю, выйграўшы ці прайграўшы, і атрымайце бясплатнае кручэнне. Да {spins} на дзень. Слоты, трэніровачныя піраміды і задачы не залічваюцца.",
  wheelSpin: "Круціць",
  wheelSkip: "Прапусціць",
  wheelPlay: "Згуляць партыю",
  wheelTomorrow: "Вяртайцеся заўтра",
  wheelGolden: "Залатое кручэнне",
  wheelGoldenTitle: "Ваша залатое кручэнне",
  wheelGoldenReady: "Залатое кручэнне гатова",
  wheelGoldenIn: {
    one: "Яшчэ {count} дзень з кручэннем да залатога кручэння",
    few: "Яшчэ {count} дні з кручэннем да залатога кручэння",
    many: "Яшчэ {count} дзён з кручэннем да залатога кручэння",
    other: "Яшчэ {count} дзён з кручэннем да залатога кручэння"
  },
  wheelRingOpens: "Кальцо адкрываецца",
  wheelRing: "КАЛЬЦО",
  wheelRespin: "+{coins} і новае кручэнне",
  wheelOdds: "Усе {fields} палёў маюць аднолькавы шанц: 1 з {fields}. Стрэлкі даюць {coins} манет і новае кручэнне.",
  wheelRingOdds: "0-0 адкрывае кальцо: {prizes} — 1 з {fields} на кожнае поле. У сярэднім кручэнне дае {average} манет.",
  wheelGoldenOdds: "Кальцо: {prizes} — 1 з {fields} на кожнае поле. У сярэднім яно дае {average} манет.",
  wheelReset: "Новыя кручэнні праз {time}",
  wheelLate: "Учарашнія кручэнні: выкарыстайце іх за {time}",
  wheelMarks: "Кручэнні сёння: гатова {ready}, выкарыстана {used}, максімум {spins}",
  wheelError: "Цяпер не ўдалося пакруціць кола. Паспрабуйце яшчэ раз.",
  dailyGoal: {
    one: "Выйграй партыю з {count} раўндам ({difficulty})",
    few: "Выйграй партыю з {count} раўндамі ({difficulty})",
    many: "Выйграй партыю з {count} раўндамі ({difficulty})",
    other: "Выйграй партыю з {count} раўнда ({difficulty})"
  },
  weeklyGoalMp: {
    one: "Згуляй і завяршы {count} сеткавую партыю",
    few: "Згуляй і завяршы {count} сеткавыя партыі",
    many: "Згуляй і завяршы {count} сеткавых партый",
    other: "Згуляй і завяршы {count} сеткавай партыі"
  },
  weeklyGoalWinEpic: {
    one: "Выйграй {count} партыю з {rounds} раўндамі на ўзроўні Epic",
    few: "Выйграй {count} партыі з {rounds} раўндамі на ўзроўні Epic",
    many: "Выйграй {count} партый з {rounds} раўндамі на ўзроўні Epic",
    other: "Выйграй {count} партыі з {rounds} раўндамі на ўзроўні Epic"
  }
} as const satisfies DailyMessages;
