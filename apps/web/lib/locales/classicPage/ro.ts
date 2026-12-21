import type { ClassicPageMessages } from "./types";

/** The public Classic Domino rules page's own texts, Romanian. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const ro = {
  title: "Regulile Classic Domino — cum se joacă domino clasic online",
  description: "Cum se joacă Classic Domino, domino clasic în patru: împărțirea pieselor, cine începe, mutări și pas, runda blocată, puncte, camere deschise și potul.",
  contents: "Cuprins",
  play: "Joacă {game}",
  footer: "{game} face parte din {site}, un joc de browser gratuit și open source.",
  shareImageAlt: "Masa de Domino Poker în mijlocul unei runde: patru mâini de domino în jurul unei mese verzi, levata în centru, tabela de scor a rundei și emblema Domino Poker."
} as const satisfies ClassicPageMessages;
