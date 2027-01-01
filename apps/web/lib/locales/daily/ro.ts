import type { DailyMessages } from "./types";

export const ro = {
  dailyTitle: "Recompense zilnice",
  dailyTabs: "Secțiunile ferestrei",
  dailyTabTasks: "Sarcini",
  dailyTabWheel: "Roată",
  dailyTabTree: "Copac",
  dailyTabPuzzles: "Enigme",
  dailyWaits: "te așteaptă ceva aici",
  wheelReady: {
    one: "{count} rotire disponibilă",
    few: "{count} rotiri disponibile",
    other: "{count} de rotiri disponibile"
  },
  wheelNone: "Joacă pentru o rotire",
  wheelDone: "Ai folosit toate rotirile de azi",
  wheelRule: "Termină o partidă, indiferent dacă pierzi sau câștigi, și primești o rotire gratuită. Până la {spins} pe zi. Sloturile, piramidele de antrenament și enigmele nu contează.",
  wheelSpin: "Rotește",
  wheelSkip: "Omite",
  wheelPlay: "Joacă o partidă",
  wheelTomorrow: "Revino mâine",
  wheelGolden: "Rotire de aur",
  wheelGoldenTitle: "Rotirea ta de aur",
  wheelGoldenReady: "Rotire de aur disponibilă",
  wheelGoldenIn: {
    one: "Încă {count} zi cu rotire până la o rotire de aur",
    few: "Încă {count} zile cu rotire până la o rotire de aur",
    other: "Încă {count} de zile cu rotire până la o rotire de aur"
  },
  wheelRingOpens: "Se deschide inelul",
  wheelRing: "INEL",
  wheelRespin: "+{coins} și o nouă rotire",
  wheelOdds: "Toate cele {fields} sectoare au aceeași șansă: 1 din {fields}. Săgețile oferă {coins} și o nouă rotire.",
  wheelRingOdds: "0-0 deschide inelul: {prizes}, 1 din {fields} fiecare. În medie, o rotire oferă {average} de monede.",
  wheelGoldenOdds: "Inelul: {prizes}, 1 din {fields} fiecare. În medie, oferă {average} de monede.",
  wheelReset: "Rotiri noi în {time}",
  wheelLate: "Rotirile de ieri: mai ai {time} să le folosești",
  wheelMarks: "Rotiri azi: disponibile {ready}, folosite {used}, cel mult {spins}",
  wheelError: "Nu s-a putut porni rotirea acum. Încearcă din nou.",
  dailyGoal: {
    one: "Câștigă un joc cu {count} rundă pe {difficulty}",
    few: "Câștigă un joc cu {count} runde pe {difficulty}",
    other: "Câștigă un joc cu {count} de runde pe {difficulty}"
  },
  weeklyGoalMp: {
    one: "Joacă și termină {count} partidă multiplayer",
    few: "Joacă și termină {count} partide multiplayer",
    other: "Joacă și termină {count} de partide multiplayer"
  },
  weeklyGoalWinEpic: {
    one: "Câștigă {count} partidă cu {rounds} de runde pe Epic",
    few: "Câștigă {count} partide cu {rounds} de runde pe Epic",
    other: "Câștigă {count} de partide cu {rounds} de runde pe Epic"
  }
} as const satisfies DailyMessages;
