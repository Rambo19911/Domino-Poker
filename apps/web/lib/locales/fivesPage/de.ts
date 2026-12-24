import type { FivesPageMessages } from "./types";

export const de = {
  title: "All Fives: Domino-Regeln – So spielst du online",
  description: "So spielst du All Fives online: offene Enden, der Kreuzstein, Punkte für Vielfache von fünf, alle Steine ablegen, blockierte Runden und das Ende der Partie.",
  lead: "All Fives: Lege passend an die offenen Enden an, punkte immer, wenn ihre Summe ein Vielfaches von fünf ergibt, und spiele bis zur Punktzahl deiner Wahl von {min} bis {max} – gegen Bots oder echte Spieler.",
  contents: "Inhalt",
  play: "{game} spielen",
  footer: "{game} ist Teil von {site}, einem kostenlosen Open-Source-Browserspiel.",
  shareImageAlt: "Ein All-Fives-Tisch mitten in einer Runde: kreuzförmig gelegte Steine mit einer Zahl an jedem offenen Ende, die Hand des Spielers am unteren Rand und das All-Fives-Emblem.",
  tableImageAlt: "Ein All-Fives-Tisch im Spiel gegen drei Bots: vom Kreuzstein aus in vier Richtungen gelegte Steine, eine Zahl an jedem offenen Ende, ihre Summe über der Hand und rechts die Punkte aller vier Spieler.",
  tableImageCaption: "Der Tisch: Die Zahl an jedem Ende zeigt, wie viel es gerade zählt, und die Summe entscheidet, ob der nächste Stein Punkte bringt."
} as const satisfies FivesPageMessages;
