import type { ClassicPageMessages } from "./types";

/** The public Classic Domino rules page's own texts, French. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const fr = {
  title: "Règles de Classic Domino — comment jouer aux dominos classiques en ligne",
  description: "Comment jouer à Classic Domino, les dominos classiques à quatre\u00a0: la donne, qui commence, tours et passes, manche bloquée, points, salles ouvertes et cagnotte.",
  contents: "Sommaire",
  play: "Jouer à {game}",
  footer: "{game} fait partie de {site}, un jeu gratuit et open source qui se joue dans le navigateur.",
  shareImageAlt: "La table de Domino Poker en pleine manche\u00a0: quatre mains de dominos autour d'une table verte, le pli au centre, le tableau des scores de la manche et l'emblème de Domino Poker."
} as const satisfies ClassicPageMessages;
