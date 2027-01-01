import type { DailyMessages } from "./types";

export const pt = {
  dailyTitle: "Recompensas diárias",
  dailyTabs: "Secções da janela",
  dailyTabTasks: "Tarefas",
  dailyTabWheel: "Roda",
  dailyTabTree: "Árvore",
  dailyTabPuzzles: "Enigmas",
  dailyWaits: "há algo à espera",
  wheelReady: {
    one: "{count} rodada pronta",
    other: "{count} rodadas prontas"
  },
  wheelNone: "Joga para ganhar uma rodada",
  wheelDone: "Todas as rodadas usadas hoje",
  wheelRule: "Termina uma partida, ganhes ou percas, e recebe uma rodada grátis. Até {spins} por dia. Slots, pirâmides de treino e enigmas não contam.",
  wheelSpin: "Rodar",
  wheelSkip: "Saltar",
  wheelPlay: "Jogar uma partida",
  wheelTomorrow: "Volta amanhã",
  wheelGolden: "Rodada dourada",
  wheelGoldenTitle: "A tua rodada dourada",
  wheelGoldenReady: "Rodada dourada pronta",
  wheelGoldenIn: {
    one: "Falta {count} dia de rodada para uma rodada dourada",
    other: "Faltam {count} dias de rodada para uma rodada dourada"
  },
  wheelRingOpens: "O anel abre-se",
  wheelRing: "ANEL",
  wheelRespin: "+{coins} e uma nova rodada",
  wheelOdds: "Todas as {fields} casas têm a mesma probabilidade: 1 em {fields}. As setas pagam {coins} e dão uma nova rodada.",
  wheelRingOdds: "O 0-0 abre o anel: {prizes}, 1 em {fields} cada. Em média, uma rodada paga {average} moedas.",
  wheelGoldenOdds: "O anel: {prizes}, 1 em {fields} cada. Em média, paga {average} moedas.",
  wheelReset: "Novas rodadas em {time}",
  wheelLate: "Rodadas de ontem: tens {time} para as usar",
  wheelMarks: "Rodadas de hoje: prontas {ready}, usadas {used}, máximo {spins}",
  wheelError: "Não foi possível rodar agora. Tenta outra vez.",
  dailyGoal: {
    one: "Vence uma partida com {count} ronda em {difficulty}",
    other: "Vence uma partida com {count} rondas em {difficulty}"
  },
  weeklyGoalMp: {
    one: "Joga e termina {count} partida multijogador",
    other: "Joga e termina {count} partidas multijogador"
  },
  weeklyGoalWinEpic: {
    one: "Vence {count} partida com {rounds} rondas em Epic",
    other: "Vence {count} partidas com {rounds} rondas em Epic"
  }
} as const satisfies DailyMessages;
