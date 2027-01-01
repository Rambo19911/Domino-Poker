import type { DailyMessages } from "./types";

export const nl = {
  dailyTitle: "Dagelijkse beloningen",
  dailyTabs: "Onderdelen van het venster",
  dailyTabTasks: "Taken",
  dailyTabWheel: "Rad",
  dailyTabTree: "Boom",
  dailyTabPuzzles: "Puzzels",
  dailyWaits: "er wacht hier iets",
  wheelReady: {
    one: "{count} draai beschikbaar",
    other: "{count} draaien beschikbaar"
  },
  wheelNone: "Speel voor een draai",
  wheelDone: "Alle draaien van vandaag gebruikt",
  wheelRule: "Speel een potje uit, of je nu wint of verliest, en je krijgt een gratis draai. Maximaal {spins} per dag. Slots, oefenpiramides en puzzels tellen niet mee.",
  wheelSpin: "Draai",
  wheelSkip: "Overslaan",
  wheelPlay: "Potje spelen",
  wheelTomorrow: "Kom morgen terug",
  wheelGolden: "Gouden draai",
  wheelGoldenTitle: "Je gouden draai",
  wheelGoldenReady: "Gouden draai beschikbaar",
  wheelGoldenIn: {
    one: "Nog {count} dag draaien tot een gouden draai",
    other: "Nog {count} dagen draaien tot een gouden draai"
  },
  wheelRingOpens: "De ring gaat open",
  wheelRing: "RING",
  wheelRespin: "+{coins} en een nieuwe draai",
  wheelOdds: "Alle {fields} vakken hebben dezelfde kans: 1 op {fields}. De pijlen geven {coins} en een nieuwe draai.",
  wheelRingOdds: "0-0 opent de ring: {prizes}, elk 1 op {fields}. Gemiddeld levert een draai {average} munten op.",
  wheelGoldenOdds: "De ring: {prizes}, elk 1 op {fields}. Gemiddeld levert hij {average} munten op.",
  wheelReset: "Nieuwe draaien over {time}",
  wheelLate: "Draaien van gisteren: gebruik ze binnen {time}",
  wheelMarks: "Draaien vandaag: {ready} beschikbaar, {used} gebruikt, maximaal {spins}",
  wheelError: "Draaien lukt nu niet. Probeer het opnieuw.",
  dailyGoal: {
    one: "Win een potje met {count} ronde op {difficulty}",
    other: "Win een potje met {count} rondes op {difficulty}"
  },
  weeklyGoalMp: {
    one: "Speel en voltooi {count} multiplayer-potje",
    other: "Speel en voltooi {count} multiplayer-potjes"
  },
  weeklyGoalWinEpic: {
    one: "Win {count} potje met {rounds} rondes op Epic",
    other: "Win {count} potjes met {rounds} rondes op Epic"
  }
} as const satisfies DailyMessages;
