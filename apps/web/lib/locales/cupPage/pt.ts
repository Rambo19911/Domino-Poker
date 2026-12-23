import type { CupPageMessages } from "./types";

/** The public Weekly Cup page's own texts, Portuguese. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const pt = {
  title: "{cup} — o torneio semanal do {site}",
  description: "O torneio semanal do {site}: como se joga o torneio por eliminatórias em tempo real, a inscrição e a confirmação, os tempos e a divisão do pote.",
  lead: "O {cup} é o torneio semanal do {site}: um torneio por eliminatórias, em tempo real, aberto a qualquer jogador com conta. A taxa de entrada e os prémios são moedas de ouro, a moeda virtual do jogo, sem valor real.",
  contents: "Índice",
  starts: "Começa todas as semanas",
  patrons: "Até ao início, qualquer jogador com conta pode doar moedas: metade vai para os prémios, metade sai do jogo. Os mecenas exibem um distintivo até a final terminar e ficam com um emblema e um troféu. Se o torneio for cancelado, todas as moedas são devolvidas.",
  play: "Abrir o torneio no jogo",
  footer: "O {cup} faz parte do {site}, um jogo de browser gratuito e de código aberto.",
  shareImageAlt: "{cup}: a visão geral do torneio com as inscrições abertas, com a contagem decrescente até ao próximo início, o pote de prémios e a sua divisão entre os finalistas, o caminho da qualificação até à final e o emblema Weekly Cup."
} as const satisfies CupPageMessages;
