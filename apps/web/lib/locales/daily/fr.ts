import type { DailyMessages } from "./types";

export const fr = {
  dailyTitle: "Récompenses quotidiennes",
  dailyTabs: "Sections de la fenêtre",
  dailyTabTasks: "Tâches",
  dailyTabWheel: "Roue",
  dailyTabTree: "Arbre",
  dailyTabPuzzles: "Énigmes",
  dailyWaits: "quelque chose vous attend ici",
  wheelReady: {
    one: "{count} tour disponible",
    other: "{count} tours disponibles"
  },
  wheelNone: "Jouez pour obtenir un tour",
  wheelDone: "Tous les tours sont utilisés aujourd'hui",
  wheelRule: "Terminez une partie, gagnée ou perdue, et obtenez un tour gratuit. Jusqu'à {spins} par jour. Les machines à sous, les pyramides d'entraînement et les énigmes ne comptent pas.",
  wheelSpin: "Tourner",
  wheelSkip: "Passer",
  wheelPlay: "Jouer une partie",
  wheelTomorrow: "Revenez demain",
  wheelGolden: "Tour doré",
  wheelGoldenTitle: "Votre tour doré",
  wheelGoldenReady: "Tour doré prêt",
  wheelGoldenIn: {
    one: "Encore {count} jour de roue avant un tour doré",
    other: "Encore {count} jours de roue avant un tour doré"
  },
  wheelRingOpens: "L'anneau s'ouvre",
  wheelRing: "ANNEAU",
  wheelRespin: "+{coins} et un nouveau tour",
  wheelOdds: "Les {fields} cases ont toutes la même probabilité : 1 sur {fields}. Les flèches rapportent {coins} et donnent un nouveau tour.",
  wheelRingOdds: "Le 0-0 ouvre l'anneau : {prizes}, 1 chance sur {fields} par case. En moyenne, un tour rapporte {average} pièces.",
  wheelGoldenOdds: "L'anneau : {prizes}, 1 chance sur {fields} par case. En moyenne, il rapporte {average} pièces.",
  wheelReset: "Nouveaux tours dans {time}",
  wheelLate: "Tours d'hier : encore {time} pour les utiliser",
  wheelMarks: "Tours aujourd'hui — disponibles : {ready}, utilisés : {used}, maximum : {spins}",
  wheelError: "Impossible de tourner la roue pour l'instant. Réessayez.",
  dailyGoal: {
    one: "Gagnez une partie de {count} manche en {difficulty}",
    other: "Gagnez une partie de {count} manches en {difficulty}"
  },
  weeklyGoalMp: {
    one: "Joue et termine {count} partie multijoueur",
    other: "Joue et termine {count} parties multijoueur"
  },
  weeklyGoalWinEpic: {
    one: "Gagne {count} partie de {rounds} manches en Epic",
    other: "Gagne {count} parties de {rounds} manches en Epic"
  }
} as const satisfies DailyMessages;
