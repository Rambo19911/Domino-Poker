import type { LeaguePageMessages } from "./types";

export const fr = {
  title: "{league} : dominos gratuits chaque jour — {site}",
  description: "Principe de la ligue hebdomadaire de {site} : une courte partie par jour, les mêmes tuiles pour le groupe, dix tuiles comme niveaux et un gain en pièces.",
  lead: "Dans la ligue hebdomadaire de {site}, vous jouez {rounds} manches par jour contre des bots. Tous les joueurs de votre groupe reçoivent les mêmes tuiles, ce qui permet de comparer les résultats.",
  account: "Un compte gratuit est nécessaire pour jouer en ligue.",
  contents: "Sommaire",
  coins: "Les pièces sont de la monnaie virtuelle. Elles ne peuvent être ni achetées ni vendues et n'ont aucune valeur en dehors du jeu.",
  play: "Ouvrir la ligue",
  footer: "La {league} fait partie de {site}, un jeu par navigateur gratuit et open source.",
  shareImageAlt: "Dix colonnes noir et or en escalier, chacune surmontée d'une tuile de domino, l'une d'elles éclairée.",
  tableImageAlt: "La fenêtre de la ligue : dix colonnes avec les tuiles des niveaux, les points de la semaine et le tableau du groupe.",
  tableImageCaption: "La fenêtre de la ligue : les niveaux, votre semaine et votre groupe."
} as const satisfies LeaguePageMessages;
