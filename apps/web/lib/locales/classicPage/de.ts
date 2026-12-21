import type { ClassicPageMessages } from "./types";

/** The public Classic Domino rules page's own texts, German. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const de = {
  title: "Classic Domino Regeln — so spielt man klassisches Domino online",
  description: "So spielt man Classic Domino, das klassische Domino zu viert: Austeilen, wer beginnt, Züge und Passen, blockierte Runde, Punkte, offene Räume und der Pot.",
  lead: "Classic Domino: Lege passend an die offenen Enden der Reihe an, werde als Erster alle Steine los und spiele bis zu der Punktzahl, die du wählst, von {min} bis {max}, gegen Bots oder echte Spieler.",
  contents: "Inhalt",
  play: "{game} spielen",
  footer: "{game} gehört zu {site}, einem kostenlosen Open-Source-Browserspiel.",
  shareImageAlt: "Der Tisch von Domino Poker mitten in einer Runde: vier Dominohände um einen grünen Tisch, der Stich in der Mitte, die Punktetabelle der Runde und das Emblem von Domino Poker."
} as const satisfies ClassicPageMessages;
