import type { DailyMessages } from "./types";

export const da = {
  dailyTitle: "Daglige belønninger",
  dailyTabs: "Dele af vinduet",
  dailyTabTasks: "Opgaver",
  dailyTabWheel: "Hjul",
  dailyTabTree: "Træ",
  dailyTabPuzzles: "Gåder",
  dailyWaits: "der venter noget her",
  wheelReady: {
    one: "{count} spin klar",
    other: "{count} spin klar"
  },
  wheelNone: "Spil og få et spin",
  wheelDone: "Alle spin brugt i dag",
  wheelRule: "Gennemfør et spil, uanset om du vinder eller taber, og få et gratis spin. Op til {spins} om dagen. Slots, øvepyramider og gåder tæller ikke.",
  wheelSpin: "Spin",
  wheelSkip: "Spring over",
  wheelPlay: "Spil et spil",
  wheelTomorrow: "Kom tilbage i morgen",
  wheelGolden: "Gyldent spin",
  wheelGoldenTitle: "Dit gyldne spin",
  wheelGoldenReady: "Gyldent spin klar",
  wheelGoldenIn: {
    one: "{count} spindag mere til et gyldent spin",
    other: "{count} spindage mere til et gyldent spin"
  },
  wheelRingOpens: "Ringen åbnes",
  wheelRing: "RING",
  wheelRespin: "+{coins} og et nyt spin",
  wheelOdds: "Alle {fields} felter har samme chance: 1 ud af {fields}. Pilene giver {coins} og et nyt spin.",
  wheelRingOdds: "0-0 åbner ringen: {prizes}, 1 ud af {fields} hver. I gennemsnit giver et spin {average} mønter.",
  wheelGoldenOdds: "Ringen: {prizes}, 1 ud af {fields} hver. I gennemsnit giver den {average} mønter.",
  wheelReset: "Nye spin om {time}",
  wheelLate: "Gårsdagens spin: brug dem inden for {time}",
  wheelMarks: "Spin i dag: {ready} klar, {used} brugt, højst {spins}",
  wheelError: "Kunne ikke spinne lige nu. Prøv igen.",
  dailyGoal: {
    one: "Vind et spil med {count} runde på {difficulty}",
    other: "Vind et spil med {count} runder på {difficulty}"
  },
  weeklyGoalMp: {
    one: "Spil og gennemfør {count} multiplayer-spil",
    other: "Spil og gennemfør {count} multiplayer-spil"
  },
  weeklyGoalWinEpic: {
    one: "Vind {count} spil med {rounds} runder på Epic",
    other: "Vind {count} spil med {rounds} runder på Epic"
  }
} as const satisfies DailyMessages;
