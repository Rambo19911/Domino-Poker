import type { ClassicPageMessages } from "./types";

/** The public Classic Domino rules page's own texts, Danish. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const da = {
  title: "Regler for Classic Domino — sådan spiller du klassisk domino online",
  description: "Sådan spiller du Classic Domino, klassisk domino for fire: uddelingen, hvem der begynder, træk og pas, blokeret runde, point, åbne rum og puljen.",
  lead: "Classic Domino: læg brikker til rækkens åbne ender, kom først af med alle dine brikker, og spil til det antal point, du vælger, fra {min} til {max}, mod bots eller rigtige spillere.",
  contents: "Indhold",
  play: "Spil {game}",
  footer: "{game} er en del af {site}, et gratis browserspil med åben kildekode.",
  shareImageAlt: "Et bord i Classic Domino midt i en runde: rækken af brikker i midten, spillerens hånd nederst, pointtavlen med de åbne ender og emblemet for Classic Domino.",
  tableImageAlt: "Et bord i Classic Domino mod tre bots: seks brikker på række i midten, spillerens hånd nederst med de spilbare brikker fremhævet og pointtavlen, der viser de åbne ender.",
  tableImageCaption: "Bordet: rækken vokser i begge ender, og pointtavlen viser, hvilke tal der kan spilles som de næste."
} as const satisfies ClassicPageMessages;
