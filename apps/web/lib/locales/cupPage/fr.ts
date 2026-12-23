import type { CupPageMessages } from "./types";

/** The public Weekly Cup page's own texts, French. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const fr = {
  title: "{cup} — le tournoi hebdomadaire de {site}",
  description: "Le tournoi hebdomadaire de {site}\u00a0: l'élimination directe en temps réel, l'inscription et la confirmation de présence, les temps et la cagnotte.",
  lead: "Le {cup} est le tournoi hebdomadaire de {site}\u00a0: un tournoi à élimination directe, joué en temps réel, ouvert à tout joueur qui a un compte. Les frais d'entrée et les prix sont des pièces d'or, la monnaie virtuelle du jeu, sans valeur réelle.",
  contents: "Sommaire",
  starts: "Début chaque semaine",
  patrons: "Jusqu'au coup d'envoi, tout joueur ayant un compte peut donner des pièces\u00a0: la moitié va aux récompenses, l'autre est retirée du jeu. Les mécènes portent un badge jusqu'à l'issue de la finale et gardent un emblème et un trophée. Si le tournoi est annulé, chaque pièce est rendue.",
  play: "Ouvrir le tournoi dans le jeu",
  footer: "Le {cup} fait partie de {site}, un jeu gratuit et open source qui se joue dans le navigateur.",
  shareImageAlt: "{cup}\u00a0: l'aperçu du tournoi, inscriptions ouvertes, avec le compte à rebours jusqu'au prochain départ, la cagnotte et son partage entre les finalistes, le parcours des qualifications à la finale et l'emblème Weekly Cup."
} as const satisfies CupPageMessages;
