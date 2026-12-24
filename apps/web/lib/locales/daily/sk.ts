import type { DailyMessages } from "./types";

export const sk = {
  dailyTitle: "Denné odmeny",
  dailyTabs: "Časti okna",
  dailyTabTasks: "Úlohy",
  dailyTabWheel: "Koleso",
  dailyTabTree: "Strom",
  dailyWaits: "niečo tu čaká",
  wheelReady: {
    one: "{count} zatočenie pripravené",
    few: "{count} zatočenia pripravené",
    other: "{count} zatočení pripravených"
  },
  wheelNone: "Hrajte o zatočenie",
  wheelDone: "Všetky dnešné zatočenia sú využité",
  wheelRule: "Dokončite hru, či už vyhráte, alebo prehráte, a získate zatočenie zadarmo. Najviac {spins} denne. Automaty a tréningové pyramídy sa nepočítajú.",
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
  wheelError: "Teraz sa nepodarilo zatočiť. Skúste to znova."
} as const satisfies DailyMessages;
