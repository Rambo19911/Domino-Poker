import type { DailyMessages } from "./types";

export const sk = {
  dailyTitle: "Denné odmeny",
  dailyTabs: "Časti okna",
  dailyTabTasks: "Úlohy",
  dailyTabWheel: "Koleso",
  dailyTabTree: "Strom",
  dailyTabPuzzles: "Hádanky",
  dailyWaits: "niečo tu čaká",
  wheelReady: {
    one: "{count} zatočenie pripravené",
    few: "{count} zatočenia pripravené",
    other: "{count} zatočení pripravených"
  },
  wheelNone: "Hrajte o zatočenie",
  wheelDone: "Všetky dnešné zatočenia sú využité",
  wheelRule: "Dokončite hru, či už vyhráte, alebo prehráte, a získate zatočenie zadarmo. Najviac {spins} denne. Automaty, tréningové pyramídy a hádanky sa nepočítajú.",
  wheelSpin: "Zatočiť",
  wheelSkip: "Preskočiť",
  wheelPlay: "Zahrať si hru",
  wheelTomorrow: "Vráťte sa zajtra",
  wheelGolden: "Zlaté zatočenie",
  wheelGoldenTitle: "Vaše zlaté zatočenie",
  wheelGoldenReady: "Zlaté zatočenie pripravené",
  wheelGoldenIn: {
    one: "Ešte {count} deň so zatočením do zlatého zatočenia",
    few: "Ešte {count} dni so zatočením do zlatého zatočenia",
    other: "Ešte {count} dní so zatočením do zlatého zatočenia"
  },
  wheelRingOpens: "Kruh sa otvára",
  wheelRing: "KRUH",
  wheelRespin: "+{coins} a nové zatočenie",
  wheelOdds: "Všetkých {fields} políčok má rovnakú šancu: 1 z {fields}. Šípky prinesú {coins} mincí a nové zatočenie.",
  wheelRingOdds: "0-0 otvára kruh: {prizes}, každé políčko 1 z {fields}. V priemere zatočenie prinesie {average} mincí.",
  wheelGoldenOdds: "Kruh: {prizes}, každé políčko 1 z {fields}. V priemere prinesie {average} mincí.",
  wheelReset: "Do nových zatočení: {time}",
  wheelLate: "Včerajšie zatočenia: na využitie máte {time}",
  wheelMarks: "Dnešné zatočenia: pripravené {ready}, využité {used}, najviac {spins}",
  wheelError: "Teraz sa nepodarilo zatočiť. Skúste to znova.",
  dailyGoal: {
    one: "Vyhraj hru s {count} kolom ({difficulty})",
    few: "Vyhraj hru s {count} kolami ({difficulty})",
    other: "Vyhraj hru s {count} kolami ({difficulty})"
  },
  weeklyGoalMp: {
    one: "Odohraj a dokonči {count} hru pre viac hráčov",
    few: "Odohraj a dokonči {count} hry pre viac hráčov",
    other: "Odohraj a dokonči {count} hier pre viac hráčov"
  },
  weeklyGoalWinEpic: {
    one: "Vyhraj {count} hru s {rounds} kolami na úrovni Epic",
    few: "Vyhraj {count} hry s {rounds} kolami na úrovni Epic",
    other: "Vyhraj {count} hier s {rounds} kolami na úrovni Epic"
  }
} as const satisfies DailyMessages;
