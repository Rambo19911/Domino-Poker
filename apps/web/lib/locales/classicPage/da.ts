import type { ClassicPageMessages } from "./types";

/** The public Classic Domino rules page's own texts, Danish. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const da = {
  title: "Regler for Classic Domino — sådan spiller du klassisk domino online",
  description: "Sådan spiller du Classic Domino, klassisk domino for fire: uddelingen, hvem der begynder, træk og pas, blokeret runde, point, åbne rum og puljen.",
  contents: "Indhold",
  play: "Spil {game}",
  footer: "{game} er en del af {site}, et gratis browserspil med åben kildekode.",
  shareImageAlt: "Bordet i Domino Poker midt i en runde: fire dominohænder omkring et grønt bord, stikket i midten, rundens pointtavle og emblemet for Domino Poker."
} as const satisfies ClassicPageMessages;
