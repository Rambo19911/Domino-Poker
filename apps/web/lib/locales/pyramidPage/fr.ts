import type { PyramidPageMessages } from "./types";

export const fr = {
  title: "Daily Pyramid : domino solitaire gratuit, un casse-tête par jour",
  description: "Domino solitaire gratuit en ligne. Résolvez la pyramide de 28 tuiles par paires qui font 12. Un nouveau casse-tête par jour pour tous, entraînement illimité.",
  lead: "Daily Pyramid est un casse-tête de dominos en solo : {tiles} tuiles face visible sur {rows} rangées, {pockets} poches et une seule question. Combien de dépôts vous suffiront ?",
  contents: "Sommaire",
  play: "Jouer à {game}",
  footer: "{game} fait partie de {site}, un jeu par navigateur gratuit et open source.",
  shareImageAlt: "Une pyramide de tuiles de domino en sept rangées sur la table, et l'emblème de Daily Pyramid.",
  tableImageAlt: "Une pyramide de 28 tuiles de domino en sept rangées, la rangée du bas libre, avec deux poches vides en dessous et les meilleurs résultats du jour à côté.",
  tableImageCaption: "La table : les tuiles libres sont claires, les tuiles recouvertes sont sombres, et les deux poches attendent sous la pyramide."
} as const satisfies PyramidPageMessages;
