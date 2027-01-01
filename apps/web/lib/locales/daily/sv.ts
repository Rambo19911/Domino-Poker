import type { DailyMessages } from "./types";

export const sv = {
  dailyTitle: "Dagliga belöningar",
  dailyTabs: "Fönstrets delar",
  dailyTabTasks: "Uppgifter",
  dailyTabWheel: "Hjul",
  dailyTabTree: "Träd",
  dailyTabPuzzles: "Kluringar",
  dailyWaits: "något väntar här",
  wheelReady: {
    one: "{count} snurr redo",
    other: "{count} snurr redo"
  },
  wheelNone: "Spela för att få ett snurr",
  wheelDone: "Alla snurr använda idag",
  wheelRule: "Slutför ett spel, oavsett vinst eller förlust, så får du ett gratissnurr. Upp till {spins} om dagen. Slots, övningspyramider och kluringar räknas inte.",
  wheelSpin: "Snurra",
  wheelSkip: "Hoppa över",
  wheelPlay: "Spela ett spel",
  wheelTomorrow: "Kom tillbaka imorgon",
  wheelGolden: "Guldsnurr",
  wheelGoldenTitle: "Ditt guldsnurr",
  wheelGoldenReady: "Guldsnurr redo",
  wheelGoldenIn: {
    one: "{count} snurrdag kvar till ett guldsnurr",
    other: "{count} snurrdagar kvar till ett guldsnurr"
  },
  wheelRingOpens: "Ringen öppnas",
  wheelRing: "RING",
  wheelRespin: "+{coins} och ett nytt snurr",
  wheelOdds: "Alla {fields} fält har samma chans: 1 på {fields}. Pilarna ger {coins} och ett nytt snurr.",
  wheelRingOdds: "0-0 öppnar ringen: {prizes}, 1 på {fields} vardera. I genomsnitt ger ett snurr {average} mynt.",
  wheelGoldenOdds: "Ringen: {prizes}, 1 på {fields} vardera. I genomsnitt ger den {average} mynt.",
  wheelReset: "Nya snurr om {time}",
  wheelLate: "Gårdagens snurr: använd dem inom {time}",
  wheelMarks: "Snurr idag: redo {ready}, använda {used}, högst {spins}",
  wheelError: "Kunde inte snurra just nu. Försök igen.",
  dailyGoal: {
    one: "Vinn ett spel med {count} runda på {difficulty}",
    other: "Vinn ett spel med {count} rundor på {difficulty}"
  },
  weeklyGoalMp: {
    one: "Spela och slutför {count} flerspelarparti",
    other: "Spela och slutför {count} flerspelarpartier"
  },
  weeklyGoalWinEpic: {
    one: "Vinn {count} parti med {rounds} rundor på Epic",
    other: "Vinn {count} partier med {rounds} rundor på Epic"
  }
} as const satisfies DailyMessages;
