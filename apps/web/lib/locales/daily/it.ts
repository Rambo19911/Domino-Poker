import type { DailyMessages } from "./types";

export const it = {
  dailyTitle: "Ricompense giornaliere",
  dailyTabs: "Sezioni della finestra",
  dailyTabTasks: "Missioni",
  dailyTabWheel: "Ruota",
  dailyTabTree: "Albero",
  dailyTabPuzzles: "Enigmi",
  dailyWaits: "qualcosa ti aspetta qui",
  wheelReady: {
    one: "{count} giro pronto",
    other: "{count} giri pronti"
  },
  wheelNone: "Gioca per un giro",
  wheelDone: "Giri di oggi esauriti",
  wheelRule: "Completa una partita, che tu vinca o perda, e ottieni un giro gratis. Fino a {spins} al giorno. Slot, piramidi di pratica ed enigmi non contano.",
  wheelSpin: "Gira",
  wheelSkip: "Salta",
  wheelPlay: "Gioca una partita",
  wheelTomorrow: "Torna domani",
  wheelGolden: "Giro d'oro",
  wheelGoldenTitle: "Il tuo giro d'oro",
  wheelGoldenReady: "Giro d'oro pronto",
  wheelGoldenIn: {
    one: "Ancora {count} giorno con un giro per il giro d'oro",
    other: "Ancora {count} giorni con un giro per il giro d'oro"
  },
  wheelRingOpens: "Si apre l'anello",
  wheelRing: "ANELLO",
  wheelRespin: "+{coins} e un nuovo giro",
  wheelOdds: "Tutti i {fields} spicchi hanno la stessa probabilità: 1 su {fields}. Le frecce pagano {coins} e danno un nuovo giro.",
  wheelRingOdds: "0-0 apre l'anello: {prizes}, 1 su {fields} ciascuno. In media un giro paga {average} monete.",
  wheelGoldenOdds: "L'anello: {prizes}, 1 su {fields} ciascuno. In media paga {average} monete.",
  wheelReset: "Nuovi giri tra {time}",
  wheelLate: "Giri di ieri: usali entro {time}",
  wheelMarks: "Giri di oggi: pronti {ready}, usati {used}, al massimo {spins}",
  wheelError: "Impossibile girare la ruota adesso. Riprova.",
  dailyGoal: {
    one: "Vinci una partita con {count} round a {difficulty}",
    other: "Vinci una partita con {count} round a {difficulty}"
  },
  weeklyGoalMp: {
    one: "Gioca e completa {count} partita multigiocatore",
    other: "Gioca e completa {count} partite multigiocatore"
  },
  weeklyGoalWinEpic: {
    one: "Vinci {count} partita con {rounds} round a Epic",
    other: "Vinci {count} partite con {rounds} round a Epic"
  }
} as const satisfies DailyMessages;
