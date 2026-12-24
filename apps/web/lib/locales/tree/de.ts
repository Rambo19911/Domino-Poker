import type { TreeMessages } from "./types";

export const de = {
  treeStep1: "Keimling",
  treeStep2: "Jungbaum",
  treeStep3: "Münzbaum",
  treeStep4: "Kronenbaum",
  treeStep5: "Sternenbaum",
  treePlantTitle: "Pflanze deinen Baum",
  treePlantText: "Pflanze ihn einmal für Münzen. Danach trägt er an jedem Tag, an dem du ein Spiel beendest, eine Frucht mit Münzen. Mehr Spieltage und mehr Münzen lassen ihn wachsen. Ein Tag ohne Spiel kostet nichts.",
  treeText: {
    one: "Bisher {count} Spieltag. An jedem Tag, an dem du ein Spiel beendest, wächst eine Frucht; die letzten {keep} warten auf dich.",
    other: "Bisher {count} Spieltage. An jedem Tag, an dem du ein Spiel beendest, wächst eine Frucht; die letzten {keep} warten auf dich."
  },
  treeCollect: "{coins} einsammeln",
  treeNoFruit: "Gerade keine Frucht. Beende heute ein Spiel, dann wächst eine.",
  treeCollected: "Heute eingesammelt. Die nächste Frucht wächst an deinem nächsten Spieltag.",
  treePerDay: "{coins} pro Spieltag",
  treePayback: {
    one: "zahlt sich in {count} Spieltag aus",
    other: "zahlt sich in {count} Spieltagen aus"
  },
  treeNeedsDays: {
    one: "braucht {count} Tag",
    other: "braucht {count} Tage"
  },
  treeNow: "Aktuell",
  treeGrown: "Erreicht",
  treePlant: "Für {coins} pflanzen",
  treeGrow: "Für {coins} wachsen lassen",
  treeCoinsShort: "{have} von {price} Münzen",
  treeDaysShort: {
    one: "Noch {count} Spieltag bis zum Wachsen",
    other: "Noch {count} Spieltage bis zum Wachsen"
  },
  treeAskPlant: {
    one: "Einen {name} für {price} Münzen pflanzen? Er bringt zusätzlich {coins} Münzen pro Spieltag und zahlt sich so in {count} Spieltag aus. Das kann nicht rückgängig gemacht werden.",
    other: "Einen {name} für {price} Münzen pflanzen? Er bringt zusätzlich {coins} Münzen pro Spieltag und zahlt sich so in {count} Spieltagen aus. Das kann nicht rückgängig gemacht werden."
  },
  treeAskGrow: {
    one: "Den Baum für {price} Münzen zu einem {name} wachsen lassen? Er bringt zusätzlich {coins} Münzen pro Spieltag und zahlt sich so in {count} Spieltag aus. Das kann nicht rückgängig gemacht werden.",
    other: "Den Baum für {price} Münzen zu einem {name} wachsen lassen? Er bringt zusätzlich {coins} Münzen pro Spieltag und zahlt sich so in {count} Spieltagen aus. Das kann nicht rückgängig gemacht werden."
  },
  treeAskNo: "Nicht jetzt",
  treeAskYes: "Wachsen lassen",
  treeFull: "Dein Baum ist ausgewachsen.",
  treeReset: "Neuer Tag in {time}",
  treeOnCard: "Dominobaum: {name}",
  treeError: "Das hat gerade nicht geklappt. Versuche es erneut."
} as const satisfies TreeMessages;
