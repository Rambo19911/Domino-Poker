import type { DailyMessages } from "./types";

export const cs = {
  dailyTitle: "Denní odměny",
  dailyTabs: "Části okna",
  dailyTabTasks: "Úkoly",
  dailyTabWheel: "Kolo",
  dailyTabTree: "Strom",
  dailyTabPuzzles: "Úlohy",
  dailyWaits: "něco tu čeká",
  wheelReady: {
    one: "{count} připravené roztočení",
    few: "{count} připravená roztočení",
    other: "{count} připravených roztočení"
  },
  wheelNone: "Hrajte o roztočení",
  wheelDone: "Dnešní roztočení jsou vyčerpána",
  wheelRule: "Dokončete hru — ať vyhrajete, nebo prohrajete — a získáte roztočení zdarma. Až {spins} denně. Automaty, tréninkové pyramidy a úlohy se nepočítají.",
  wheelSpin: "Roztočit",
  wheelSkip: "Přeskočit",
  wheelPlay: "Zahrát si hru",
  wheelTomorrow: "Vraťte se zítra",
  wheelGolden: "Zlaté roztočení",
  wheelGoldenTitle: "Vaše zlaté roztočení",
  wheelGoldenReady: "Zlaté roztočení je připraveno",
  wheelGoldenIn: {
    one: "Ještě {count} den s roztočením do zlatého roztočení",
    few: "Ještě {count} dny s roztočením do zlatého roztočení",
    other: "Ještě {count} dní s roztočením do zlatého roztočení"
  },
  wheelRingOpens: "Kruh se otevírá",
  wheelRing: "KRUH",
  wheelRespin: "+{coins} a nové roztočení",
  wheelOdds: "Všech {fields} políček má stejnou šanci: 1 z {fields}. Šipky dávají {coins} a nové roztočení.",
  wheelRingOdds: "0-0 otevře kruh: {prizes}, každé políčko 1 z {fields}. Roztočení v průměru vynese {average} mincí.",
  wheelGoldenOdds: "Kruh: {prizes}, každé políčko 1 z {fields}. V průměru vynese {average} mincí.",
  wheelReset: "Nová roztočení za {time}",
  wheelLate: "Včerejší roztočení: na využití zbývá {time}",
  wheelMarks: "Dnešní roztočení: připraveno {ready}, využito {used}, nejvýše {spins}",
  wheelError: "Kolo teď nelze roztočit. Zkuste to znovu.",
  dailyGoal: {
    one: "Vyhraj hru s {count} kolem ({difficulty})",
    few: "Vyhraj hru se {count} koly ({difficulty})",
    other: "Vyhraj hru s {count} koly ({difficulty})"
  },
  weeklyGoalMp: {
    one: "Odehraj a dokonči {count} hru pro více hráčů",
    few: "Odehraj a dokonči {count} hry pro více hráčů",
    other: "Odehraj a dokonči {count} her pro více hráčů"
  },
  weeklyGoalWinEpic: {
    one: "Vyhraj {count} hru s {rounds} koly na úrovni Epic",
    few: "Vyhraj {count} hry s {rounds} koly na úrovni Epic",
    other: "Vyhraj {count} her s {rounds} koly na úrovni Epic"
  }
} as const satisfies DailyMessages;
