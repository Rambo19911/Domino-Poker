import type { ClassicPageMessages } from "./types";

/** The public Classic Domino rules page's own texts, German. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const de = {
  title: "Classic Domino Regeln — so spielt man klassisches Domino online",
  description: "So spielt man Classic Domino, das klassische Domino zu viert: Austeilen, wer beginnt, Züge und Passen, blockierte Runde, Punkte, offene Räume und der Pot.",
  lead: "Classic Domino: Lege passend an die offenen Enden der Reihe an, werde als Erster alle Steine los und spiele bis zu der Punktzahl, die du wählst, von {min} bis {max}, gegen Bots oder echte Spieler.",
  contents: "Inhalt",
  play: "{game} spielen",
  footer: "{game} gehört zu {site}, einem kostenlosen Open-Source-Browserspiel.",
  shareImageAlt: "Ein Tisch von Classic Domino mitten in einer Runde: die Reihe der Steine in der Mitte, die Hand des Spielers am unteren Rand, die Punktetabelle mit den offenen Enden und das Emblem von Classic Domino.",
  tableImageAlt: "Ein Tisch von Classic Domino gegen drei Bots: sechs Steine in einer Reihe in der Mitte, die Hand des Spielers am unteren Rand mit hervorgehobenen spielbaren Steinen und die Punktetabelle mit den offenen Enden.",
  tableImageCaption: "Der Tisch: Die Reihe wächst an beiden Enden, und die Punktetabelle zeigt, welche Zahlen als Nächstes angelegt werden können."
} as const satisfies ClassicPageMessages;
