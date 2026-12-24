import type { FivesPageMessages } from "./types";

export const fr = {
  title: "Règles du domino All Fives — Comment jouer en ligne",
  description: "Comment jouer à All Fives en ligne : bouts libres, pivot, points pour les multiples de cinq, pose de la dernière tuile, manches bloquées et fin de partie.",
  lead: "All Fives : posez vos tuiles sur les bouts libres, marquez dès que leur somme est un multiple de cinq et jouez jusqu'au score de votre choix, de {min} à {max} points, contre des bots ou de vrais joueurs.",
  contents: "Sommaire",
  play: "Jouer à {game}",
  footer: "{game} fait partie de {site}, un jeu par navigateur gratuit et open source.",
  shareImageAlt: "Une table All Fives en cours de manche : des tuiles posées en croix avec un nombre à chaque bout libre, la main du joueur en bas et l'emblème d'All Fives.",
  tableImageAlt: "Une table All Fives contre trois bots : des tuiles posées à partir du pivot dans quatre directions, un nombre à chaque bout libre, leur somme au-dessus de la main et les points des quatre joueurs à droite.",
  tableImageCaption: "La table : le nombre à chaque bout indique sa valeur actuelle, et la somme détermine si la tuile suivante rapporte des points."
} as const satisfies FivesPageMessages;
