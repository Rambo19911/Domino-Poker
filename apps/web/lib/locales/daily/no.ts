import type { DailyMessages } from "./types";

export const no = {
  dailyTitle: "Daglige belønninger",
  dailyTabs: "Deler av vinduet",
  dailyTabTasks: "Oppgaver",
  dailyTabWheel: "Hjul",
  dailyTabTree: "Tre",
  dailyTabPuzzles: "Nøtter",
  dailyWaits: "noe venter her",
  wheelReady: {
    one: "{count} spinn klart",
    other: "{count} spinn klare"
  },
  wheelNone: "Spill for å få et spinn",
  wheelDone: "Alle spinn brukt i dag",
  wheelRule: "Fullfør et parti, enten du vinner eller taper, og få et gratis spinn. Opptil {spins} om dagen. Spilleautomater, øvingspyramider og nøtter teller ikke.",
  wheelSpin: "Spinn",
  wheelSkip: "Hopp over",
  wheelPlay: "Spill et parti",
  wheelTomorrow: "Kom tilbake i morgen",
  wheelGolden: "Gullspinn",
  wheelGoldenTitle: "Gullspinnet ditt",
  wheelGoldenReady: "Gullspinn klart",
  wheelGoldenIn: {
    one: "{count} spinndag igjen til et gullspinn",
    other: "{count} spinndager igjen til et gullspinn"
  },
  wheelRingOpens: "Ringen åpnes",
  wheelRing: "RING",
  wheelRespin: "+{coins} og et nytt spinn",
  wheelOdds: "Alle {fields} feltene har lik sjanse: 1 av {fields}. Pilene gir {coins} og et nytt spinn.",
  wheelRingOdds: "0-0 åpner ringen: {prizes}, 1 av {fields} for hver. I snitt gir et spinn {average} mynter.",
  wheelGoldenOdds: "Ringen: {prizes}, 1 av {fields} for hver. I snitt gir den {average} mynter.",
  wheelReset: "Nye spinn om {time}",
  wheelLate: "Gårsdagens spinn: bruk dem innen {time}",
  wheelMarks: "Spinn i dag: {ready} klare, {used} brukt, maks {spins}",
  wheelError: "Kunne ikke spinne akkurat nå. Prøv igjen.",
  dailyGoal: {
    one: "Vinn et spill med {count} runde på {difficulty}",
    other: "Vinn et spill med {count} runder på {difficulty}"
  },
  weeklyGoalMp: {
    one: "Spill og fullfør {count} flerspillerparti",
    other: "Spill og fullfør {count} flerspillerpartier"
  },
  weeklyGoalWinEpic: {
    one: "Vinn {count} parti med {rounds} runder på Epic",
    other: "Vinn {count} partier med {rounds} runder på Epic"
  }
} as const satisfies DailyMessages;
