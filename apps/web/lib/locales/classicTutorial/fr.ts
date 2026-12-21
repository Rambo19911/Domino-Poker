import type { TutorialMessages } from "./types";

/** The first game's hints, French; the keys are English's (`en.ts`). */
export const fr = {
  play: "Touchez une tuile éclairée pour la jouer\u00a0: un de ses nombres correspond à un bout de la ligne.",
  chooseEnd: "Cette tuile va aux deux bouts de la ligne. Touchez le bout où la poser.",
  clock: "Un tour dure {seconds} secondes. Ensuite, le jeu pose une tuile pour vous.",
  pass: "Aucune de vos tuiles ne convient\u00a0: le jeu passe pour vous. Il n'y a pas de pioche.",
  roundWon: "Qui pose sa dernière tuile gagne la manche et marque les points restés dans les autres mains.",
  blocked: "Si personne ne peut jouer, la main la plus faible gagne. À égalité, nul ne marque.",
  target: "Les points s'additionnent de manche en manche. Le premier à {target} gagne la partie.",
  skip: "Passer le tutoriel"
} as const satisfies TutorialMessages;
