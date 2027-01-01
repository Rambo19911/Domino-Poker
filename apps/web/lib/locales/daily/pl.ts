import type { DailyMessages } from "./types";

export const pl = {
  dailyTitle: "Nagrody dzienne",
  dailyTabs: "Części okna",
  dailyTabTasks: "Zadania",
  dailyTabWheel: "Koło",
  dailyTabTree: "Drzewo",
  dailyTabPuzzles: "Zagadki",
  dailyWaits: "coś tu czeka",
  wheelReady: {
    one: "{count} zakręcenie gotowe",
    few: "{count} zakręcenia gotowe",
    many: "{count} zakręceń gotowych",
    other: "{count} zakręceń gotowych"
  },
  wheelNone: "Zagraj, by zakręcić",
  wheelDone: "Dziś wykorzystano wszystkie zakręcenia",
  wheelRule: "Ukończ grę, niezależnie od wyniku, a dostaniesz darmowe zakręcenie. Do {spins} dziennie. Automaty, piramidy treningowe i zagadki się nie liczą.",
  wheelSpin: "Zakręć",
  wheelSkip: "Pomiń",
  wheelPlay: "Zagraj partię",
  wheelTomorrow: "Wróć jutro",
  wheelGolden: "Złote zakręcenie",
  wheelGoldenTitle: "Twoje złote zakręcenie",
  wheelGoldenReady: "Złote zakręcenie gotowe",
  wheelGoldenIn: {
    one: "Jeszcze {count} dzień z zakręceniem do złotego zakręcenia",
    few: "Jeszcze {count} dni z zakręceniem do złotego zakręcenia",
    many: "Jeszcze {count} dni z zakręceniem do złotego zakręcenia",
    other: "Jeszcze {count} dni z zakręceniem do złotego zakręcenia"
  },
  wheelRingOpens: "Krąg się otwiera",
  wheelRing: "KRĄG",
  wheelRespin: "+{coins} i nowe zakręcenie",
  wheelOdds: "Każde z {fields} pól ma taką samą szansę: 1 na {fields}. Strzałki dają {coins} i nowe zakręcenie.",
  wheelRingOdds: "0-0 otwiera krąg: {prizes}, każde pole 1 na {fields}. Średnio zakręcenie daje {average} monet.",
  wheelGoldenOdds: "Krąg: {prizes}, każde pole 1 na {fields}. Średnio daje {average} monet.",
  wheelReset: "Nowe zakręcenia za {time}",
  wheelLate: "Wczorajsze zakręcenia: wykorzystaj je w ciągu {time}",
  wheelMarks: "Dzisiejsze zakręcenia — gotowe: {ready}, wykorzystane: {used}, maksymalnie: {spins}",
  wheelError: "Nie udało się teraz zakręcić kołem. Spróbuj ponownie.",
  dailyGoal: {
    one: "Wygraj grę z {count} rundą ({difficulty})",
    few: "Wygraj grę z {count} rundami ({difficulty})",
    many: "Wygraj grę z {count} rundami ({difficulty})",
    other: "Wygraj grę z {count} rundy ({difficulty})"
  },
  weeklyGoalMp: {
    one: "Rozegraj i ukończ {count} grę wieloosobową",
    few: "Rozegraj i ukończ {count} gry wieloosobowe",
    many: "Rozegraj i ukończ {count} gier wieloosobowych",
    other: "Rozegraj i ukończ {count} gry wieloosobowej"
  },
  weeklyGoalWinEpic: {
    one: "Wygraj {count} grę z {rounds} rundami na poziomie Epic",
    few: "Wygraj {count} gry z {rounds} rundami na poziomie Epic",
    many: "Wygraj {count} gier z {rounds} rundami na poziomie Epic",
    other: "Wygraj {count} gry z {rounds} rundami na poziomie Epic"
  }
} as const satisfies DailyMessages;
