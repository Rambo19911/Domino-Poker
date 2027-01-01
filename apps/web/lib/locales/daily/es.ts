import type { DailyMessages } from "./types";

export const es = {
  dailyTitle: "Recompensas diarias",
  dailyTabs: "Secciones de la ventana",
  dailyTabTasks: "Tareas",
  dailyTabWheel: "Ruleta",
  dailyTabTree: "Árbol",
  dailyTabPuzzles: "Acertijos",
  dailyWaits: "algo te espera aquí",
  wheelReady: {
    one: "{count} giro listo",
    other: "{count} giros listos"
  },
  wheelNone: "Juega para conseguir un giro",
  wheelDone: "Ya usaste todos los giros de hoy",
  wheelRule: "Termina una partida, ganes o pierdas, y recibe un giro gratis. Hasta {spins} al día. No cuentan Slots, las pirámides de práctica ni los acertijos.",
  wheelSpin: "Girar",
  wheelSkip: "Saltar",
  wheelPlay: "Jugar una partida",
  wheelTomorrow: "Vuelve mañana",
  wheelGolden: "Giro dorado",
  wheelGoldenTitle: "Tu giro dorado",
  wheelGoldenReady: "Giro dorado listo",
  wheelGoldenIn: {
    one: "Gira {count} día más para un giro dorado",
    other: "Gira {count} días más para un giro dorado"
  },
  wheelRingOpens: "Se abre el anillo",
  wheelRing: "ANILLO",
  wheelRespin: "+{coins} y un nuevo giro",
  wheelOdds: "Las {fields} casillas tienen la misma probabilidad: 1 entre {fields}. Las flechas pagan {coins} y dan un nuevo giro.",
  wheelRingOdds: "El 0-0 abre el anillo: {prizes}, 1 entre {fields} cada uno. En promedio, un giro paga {average} monedas.",
  wheelGoldenOdds: "El anillo: {prizes}, 1 entre {fields} cada uno. En promedio, paga {average} monedas.",
  wheelReset: "Nuevos giros en {time}",
  wheelLate: "Giros de ayer: tienes {time} para usarlos",
  wheelMarks: "Giros de hoy: listos {ready}, usados {used}, máximo {spins}",
  wheelError: "No se puede girar ahora. Inténtalo de nuevo.",
  dailyGoal: {
    one: "Gana una partida con {count} ronda en {difficulty}",
    other: "Gana una partida con {count} rondas en {difficulty}"
  },
  weeklyGoalMp: {
    one: "Juega y termina {count} partida multijugador",
    other: "Juega y termina {count} partidas multijugador"
  },
  weeklyGoalWinEpic: {
    one: "Gana {count} partida de {rounds} rondas en Epic",
    other: "Gana {count} partidas de {rounds} rondas en Epic"
  }
} as const satisfies DailyMessages;
