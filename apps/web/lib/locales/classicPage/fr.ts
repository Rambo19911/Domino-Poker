import type { ClassicPageMessages } from "./types";

/** The public Classic Domino rules page's own texts, French. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const fr = {
  title: "Règles de Classic Domino — comment jouer aux dominos classiques en ligne",
  description: "Comment jouer à Classic Domino, les dominos classiques à quatre\u00a0: la donne, qui commence, tours et passes, manche bloquée, points, salles ouvertes et cagnotte.",
  lead: "Classic Domino\u00a0: posez vos tuiles aux bouts ouverts de la ligne, soyez le premier à vider votre main et jouez jusqu'au nombre de points que vous choisissez, de {min} à {max}, contre des bots ou de vrais joueurs.",
  contents: "Sommaire",
  play: "Jouer à {game}",
  footer: "{game} fait partie de {site}, un jeu gratuit et open source qui se joue dans le navigateur.",
  shareImageAlt: "Une table de Classic Domino en cours de manche\u00a0: la ligne de tuiles au centre, la main du joueur en bas, le tableau des scores avec les bouts ouverts et l'emblème de Classic Domino.",
  tableImageAlt: "Une table de Classic Domino contre trois bots\u00a0: six tuiles posées en ligne au centre, la main du joueur en bas avec les tuiles jouables mises en évidence, et le tableau des scores qui montre les bouts ouverts.",
  tableImageCaption: "La table\u00a0: la ligne s'allonge par ses deux bouts, et le tableau des scores indique quels numéros peuvent être joués ensuite."
} as const satisfies ClassicPageMessages;
