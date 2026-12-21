import type { TutorialMessages } from "./types";

/** The first game's hints, Portuguese; the keys are English's (`en.ts`). */
export const pt = {
  play: "Toca numa peça iluminada para a jogar: um dos seus números coincide com uma ponta da linha.",
  chooseEnd: "Esta peça encaixa nas duas pontas da linha. Toca na ponta onde a queres pôr.",
  clock: "Uma jogada dura {seconds} segundos. Depois, o jogo joga uma peça por ti.",
  pass: "Nenhuma das tuas peças encaixa, por isso o jogo passa por ti. Não há peças para comprar.",
  roundWon: "Quem joga a sua última peça ganha a ronda e marca os pontos que sobram nas outras mãos.",
  blocked: "Se ninguém pode jogar, ganha a mão com menos pontos. Em caso de empate, ninguém marca.",
  target: "Os pontos somam-se de ronda para ronda. Ganha o jogo o primeiro a chegar a {target}.",
  skip: "Saltar o tutorial"
} as const satisfies TutorialMessages;
