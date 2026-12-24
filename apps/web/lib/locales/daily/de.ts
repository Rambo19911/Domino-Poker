import type { DailyMessages } from "./types";

export const de = {
  dailyTitle: "Tägliche Belohnungen",
  dailyTabs: "Bereiche des Fensters",
  dailyTabTasks: "Aufgaben",
  dailyTabWheel: "Glücksrad",
  dailyTabTree: "Baum",
  dailyWaits: "hier wartet etwas",
  wheelReady: {
    one: "{count} Dreh bereit",
    other: "{count} Drehs bereit"
  },
  wheelNone: "Spiele für einen Dreh",
  wheelDone: "Alle Drehs für heute verbraucht",
  wheelRule: "Beende ein Spiel – egal ob Sieg oder Niederlage – und erhalte einen kostenlosen Dreh. Bis zu {spins} pro Tag. Slots und Übungspyramiden zählen nicht.",
  wheelSpin: "Drehen",
  wheelSkip: "Überspringen",
  wheelPlay: "Spiel starten",
  wheelTomorrow: "Komm morgen wieder",
  wheelGolden: "Goldener Dreh",
  wheelGoldenTitle: "Dein goldener Dreh",
  wheelGoldenReady: "Goldener Dreh bereit",
  wheelGoldenIn: {
    one: "Noch {count} Tag am Glücksrad bis zum goldenen Dreh",
    other: "Noch {count} Tage am Glücksrad bis zum goldenen Dreh"
  },
  wheelRingOpens: "Der Ring öffnet sich",
  wheelRing: "RING",
  wheelRespin: "+{coins} und ein neuer Dreh",
  wheelOdds: "Alle {fields} Felder haben die gleiche Chance: 1 zu {fields}. Die Pfeile bringen {coins} und einen neuen Dreh.",
  wheelRingOdds: "0-0 öffnet den Ring: {prizes}, je 1 zu {fields}. Im Schnitt bringt ein Dreh {average} Münzen.",
  wheelGoldenOdds: "Der Ring: {prizes}, je 1 zu {fields}. Im Schnitt bringt er {average} Münzen.",
  wheelReset: "Neue Drehs in {time}",
  wheelLate: "Drehs von gestern: noch {time} nutzbar",
  wheelMarks: "Drehs heute: {ready} bereit, {used} verbraucht, maximal {spins}",
  wheelError: "Drehen gerade nicht möglich. Versuche es erneut."
} as const satisfies DailyMessages;
