import type { TreeMessages } from "./types";

export const fr = {
  treeStep1: "Jeune pousse",
  treeStep2: "Arbrisseau",
  treeStep3: "Arbre à pièces",
  treeStep4: "Arbre à couronnes",
  treeStep5: "Arbre aux étoiles",
  treePlantTitle: "Plantez votre arbre",
  treePlantText: "Plantez-le une fois contre des pièces. Ensuite, chaque jour où vous terminez une partie, il donne un fruit contenant des pièces. Avec plus de jours de jeu et de pièces, vous pouvez le faire grandir. Un jour sans partie ne coûte rien.",
  treeText: {
    one: "{count} jour de jeu jusqu'ici. Chaque jour où vous terminez une partie, un fruit pousse ; les {keep} derniers vous attendent.",
    other: "{count} jours de jeu jusqu'ici. Chaque jour où vous terminez une partie, un fruit pousse ; les {keep} derniers vous attendent."
  },
  treeCollect: "Récolter {coins}",
  treeNoFruit: "Aucun fruit pour l'instant. Terminez une partie aujourd'hui pour en faire pousser un.",
  treeCollected: "Récolté aujourd'hui. Le prochain fruit poussera lors de votre prochain jour de jeu.",
  treePerDay: "{coins} par jour de jeu",
  treePayback: {
    one: "rentabilisé en {count} jour de jeu",
    other: "rentabilisé en {count} jours de jeu"
  },
  treeNeedsDays: {
    one: "requiert {count} jour",
    other: "requiert {count} jours"
  },
  treeNow: "Actuel",
  treeGrown: "Franchi",
  treePlant: "Planter pour {coins}",
  treeGrow: "Faire grandir pour {coins}",
  treeCoinsShort: "{have} sur {price} pièces",
  treeDaysShort: {
    one: "Encore {count} jour de jeu pour le faire grandir",
    other: "Encore {count} jours de jeu pour le faire grandir"
  },
  treeAskPlant: {
    one: "Planter une {name} pour {price} pièces ? Cela ajoute {coins} pièces par jour de jeu, donc c'est rentabilisé en {count} jour de jeu. Cette action est irréversible.",
    other: "Planter une {name} pour {price} pièces ? Cela ajoute {coins} pièces par jour de jeu, donc c'est rentabilisé en {count} jours de jeu. Cette action est irréversible."
  },
  treeAskGrow: {
    one: "Le faire évoluer en {name} pour {price} pièces ? Cela ajoute {coins} pièces par jour de jeu, donc c'est rentabilisé en {count} jour de jeu. Cette action est irréversible.",
    other: "Le faire évoluer en {name} pour {price} pièces ? Cela ajoute {coins} pièces par jour de jeu, donc c'est rentabilisé en {count} jours de jeu. Cette action est irréversible."
  },
  treeAskNo: "Pas maintenant",
  treeAskYes: "Faire grandir",
  treeFull: "Votre arbre a fini de grandir.",
  treeReset: "Nouveau jour dans {time}",
  treeOnCard: "Arbre à dominos : {name}",
  treeError: "Impossible pour le moment. Réessayez."
} as const satisfies TreeMessages;
