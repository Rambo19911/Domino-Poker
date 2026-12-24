import type { TreeMessages } from "./types";

export const it = {
  treeStep1: "Germoglio",
  treeStep2: "Alberello",
  treeStep3: "Albero delle monete",
  treeStep4: "Albero delle corone",
  treeStep5: "Albero delle stelle",
  treePlantTitle: "Pianta il tuo albero",
  treePlantText: "Piantalo una volta con le monete. Poi, ogni giorno in cui completi una partita, ti dà un frutto con monete. Più giorni di gioco e più monete lo fanno crescere. Un giorno senza partite non costa nulla.",
  treeText: {
    one: "{count} giorno di gioco finora. Ogni giorno in cui completi una partita cresce un frutto; gli ultimi {keep} ti aspettano.",
    other: "{count} giorni di gioco finora. Ogni giorno in cui completi una partita cresce un frutto; gli ultimi {keep} ti aspettano."
  },
  treeCollect: "Raccogli {coins}",
  treeNoFruit: "Nessun frutto ora. Completa una partita oggi e ne crescerà uno.",
  treeCollected: "Raccolto oggi. Il prossimo frutto crescerà nel tuo prossimo giorno di gioco.",
  treePerDay: "{coins} per giorno di gioco",
  treePayback: {
    one: "si ripaga in {count} giorno di gioco",
    other: "si ripaga in {count} giorni di gioco"
  },
  treeNeedsDays: {
    one: "richiede {count} giorno",
    other: "richiede {count} giorni"
  },
  treeNow: "Attuale",
  treeGrown: "Superato",
  treePlant: "Piantalo per {coins}",
  treeGrow: "Fallo crescere per {coins}",
  treeCoinsShort: "{have} su {price} monete",
  treeDaysShort: {
    one: "Ancora {count} giorno di gioco per crescere",
    other: "Ancora {count} giorni di gioco per crescere"
  },
  treeAskPlant: {
    one: "Vuoi piantare un {name} per {price} monete? Aggiunge {coins} monete a ogni giorno di gioco, così si ripaga in {count} giorno di gioco. Non si può annullare.",
    other: "Vuoi piantare un {name} per {price} monete? Aggiunge {coins} monete a ogni giorno di gioco, così si ripaga in {count} giorni di gioco. Non si può annullare."
  },
  treeAskGrow: {
    one: "Vuoi farlo diventare un {name} per {price} monete? Aggiunge {coins} monete a ogni giorno di gioco, così si ripaga in {count} giorno di gioco. Non si può annullare.",
    other: "Vuoi farlo diventare un {name} per {price} monete? Aggiunge {coins} monete a ogni giorno di gioco, così si ripaga in {count} giorni di gioco. Non si può annullare."
  },
  treeAskNo: "Non ora",
  treeAskYes: "Fai crescere",
  treeFull: "Il tuo albero è cresciuto al massimo.",
  treeReset: "Nuovo giorno tra {time}",
  treeOnCard: "Albero del domino: {name}",
  treeError: "Impossibile farlo ora. Riprova."
} as const satisfies TreeMessages;
