import type { DailyMessages } from "./types";

export const hu = {
  dailyTitle: "Napi jutalmak",
  dailyTabs: "Az ablak részei",
  dailyTabTasks: "Feladatok",
  dailyTabWheel: "Kerék",
  dailyTabTree: "Fa",
  dailyTabPuzzles: "Fejtörők",
  dailyWaits: "vár rád valami",
  wheelReady: {
    one: "{count} pörgetés elérhető",
    other: "{count} pörgetés elérhető"
  },
  wheelNone: "Játssz egy pörgetésért",
  wheelDone: "Mára elfogytak a pörgetések",
  wheelRule: "Fejezz be egy játszmát, akár nyersz, akár veszítesz, és kapsz egy ingyenes pörgetést. Naponta legfeljebb {spins} jár. A nyerőgép, a gyakorlópiramisok és a fejtörők nem számítanak.",
  wheelSpin: "Pörgetés",
  wheelSkip: "Átugrás",
  wheelPlay: "Játék indítása",
  wheelTomorrow: "Gyere vissza holnap",
  wheelGolden: "Aranypörgetés",
  wheelGoldenTitle: "Az aranypörgetésed",
  wheelGoldenReady: "Aranypörgetés elérhető",
  wheelGoldenIn: {
    one: "Még {count} pörgetős nap az aranypörgetésig",
    other: "Még {count} pörgetős nap az aranypörgetésig"
  },
  wheelRingOpens: "Megnyílik a gyűrű",
  wheelRing: "GYŰRŰ",
  wheelRespin: "+{coins} és új pörgetés",
  wheelOdds: "Mind a {fields} mező esélye azonos: 1 a {fields}-ből. A nyilak {coins} érmét fizetnek, és új pörgetést adnak.",
  wheelRingOdds: "A 0-0 megnyitja a gyűrűt: {prizes}, egyenként 1 a {fields}-ból. Egy pörgetés átlagosan {average} érmét fizet.",
  wheelGoldenOdds: "A gyűrű: {prizes}, egyenként 1 a {fields}-ból. Átlagosan {average} érmét fizet.",
  wheelReset: "Új pörgetések {time} múlva",
  wheelLate: "Tegnapi pörgetések: {time} múlva lejárnak",
  wheelMarks: "Mai pörgetések: {ready} elérhető, {used} felhasznált, legfeljebb {spins}",
  wheelError: "Most nem sikerült a pörgetés. Próbáld újra.",
  dailyGoal: {
    one: "Nyerj egy {count} fordulós játszmát ({difficulty})",
    other: "Nyerj egy {count} fordulós játszmát ({difficulty})"
  },
  weeklyGoalMp: {
    one: "Játssz le és fejezz be {count} többjátékos játszmát",
    other: "Játssz le és fejezz be {count} többjátékos játszmát"
  },
  weeklyGoalWinEpic: {
    one: "Nyerj {count} játszmát {rounds} fordulóval (Epic)",
    other: "Nyerj {count} játszmát {rounds} fordulóval (Epic)"
  }
} as const satisfies DailyMessages;
