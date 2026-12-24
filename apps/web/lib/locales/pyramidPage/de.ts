import type { PyramidPageMessages } from "./types";

export const de = {
  title: "Daily Pyramid: Kostenloses Domino-Solitär – ein Rätsel pro Tag",
  description: "Domino-Solitär gratis online im Browser. Räume eine Pyramide aus 28 Steinen in Paaren ab, die 12 ergeben. Täglich ein neues Rätsel für alle und endloses Üben.",
  lead: "Daily Pyramid ist ein Domino-Rätsel für einen Spieler: {tiles} aufgedeckte Steine in {rows} Reihen, {pockets} Fächer und eine Frage. Mit wie wenigen Ablagen kommst du aus?",
  contents: "Inhalt",
  play: "{game} spielen",
  footer: "{game} ist Teil von {site}, einem kostenlosen Open-Source-Browserspiel.",
  shareImageAlt: "Eine Pyramide aus Dominosteinen in sieben Reihen auf dem Tisch und das Emblem von Daily Pyramid.",
  tableImageAlt: "Eine Pyramide aus 28 Dominosteinen in sieben Reihen, die unterste Reihe frei, mit zwei leeren Fächern darunter und den besten Ergebnissen des Tages daneben.",
  tableImageCaption: "Der Tisch: Freie Steine sind hell, überdeckte sind dunkel, und die beiden Fächer warten unter der Pyramide."
} as const satisfies PyramidPageMessages;
