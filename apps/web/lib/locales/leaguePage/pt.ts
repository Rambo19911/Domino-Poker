import type { LeaguePageMessages } from "./types";

export const pt = {
  title: "{league}: jogo diário de dominó grátis no {site}",
  description: "Como funciona a liga semanal do {site}: uma partida curta por dia, as mesmas peças para todo o grupo, dez peças como níveis e um prémio em moedas.",
  lead: "Na liga semanal do {site}, jogas {rounds} mãos por dia contra bots. Todos no teu grupo recebem as mesmas peças, pelo que os resultados podem ser comparados.",
  account: "Precisas de uma conta gratuita para jogar na liga.",
  contents: "Índice",
  coins: "As moedas são dinheiro fictício. Não podem ser compradas nem vendidas e não têm valor fora do jogo.",
  play: "Abrir a liga",
  footer: "A {league} faz parte do {site}, um jogo de browser gratuito e de código aberto.",
  shareImageAlt: "Dez colunas pretas e douradas em escada, com uma peça de dominó em cada uma, uma delas iluminada.",
  tableImageAlt: "A janela da liga: dez colunas com as peças dos níveis, os pontos da semana e a tabela do grupo.",
  tableImageCaption: "A janela da liga: os níveis, a tua semana e o teu grupo."
} as const satisfies LeaguePageMessages;
