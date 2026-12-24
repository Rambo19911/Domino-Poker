import type { TreeMessages } from "./types";

export const pt = {
  treeStep1: "Muda",
  treeStep2: "Árvore jovem",
  treeStep3: "Árvore de moedas",
  treeStep4: "Árvore de coroas",
  treeStep5: "Árvore de estrelas",
  treePlantTitle: "Planta a tua árvore",
  treePlantText: "Planta-a uma vez, com moedas. Depois, em cada dia em que terminas uma partida, dá um fruto com moedas. Mais dias de jogo e mais moedas fazem-na crescer. Um dia sem jogar não custa nada.",
  treeText: {
    one: "Dias de jogo até agora: {count}. Em cada dia em que terminas uma partida cresce um fruto; os últimos {keep} ficam à tua espera.",
    other: "Dias de jogo até agora: {count}. Em cada dia em que terminas uma partida cresce um fruto; os últimos {keep} ficam à tua espera."
  },
  treeCollect: "Recolher {coins}",
  treeNoFruit: "Sem frutos agora. Termina uma partida hoje e cresce um.",
  treeCollected: "Recolhido hoje. O próximo fruto cresce no teu próximo dia de jogo.",
  treePerDay: "{coins} por dia de jogo",
  treePayback: {
    one: "recuperas o custo em {count} dia de jogo",
    other: "recuperas o custo em {count} dias de jogo"
  },
  treeNeedsDays: {
    one: "precisa de {count} dia",
    other: "precisa de {count} dias"
  },
  treeNow: "Atual",
  treeGrown: "Concluído",
  treePlant: "Plantar por {coins}",
  treeGrow: "Fazer crescer por {coins}",
  treeCoinsShort: "{have} de {price} moedas",
  treeDaysShort: {
    one: "mais {count} dia de jogo para crescer",
    other: "mais {count} dias de jogo para crescer"
  },
  treeAskPlant: {
    one: "Plantar uma {name} por {price} moedas? Acrescenta {coins} moedas a cada dia de jogo, por isso recuperas o custo em {count} dia de jogo. Isto não pode ser desfeito.",
    other: "Plantar uma {name} por {price} moedas? Acrescenta {coins} moedas a cada dia de jogo, por isso recuperas o custo em {count} dias de jogo. Isto não pode ser desfeito."
  },
  treeAskGrow: {
    one: "Fazê-la crescer até se tornar uma {name} por {price} moedas? Acrescenta {coins} moedas a cada dia de jogo, por isso recuperas o custo em {count} dia de jogo. Isto não pode ser desfeito.",
    other: "Fazê-la crescer até se tornar uma {name} por {price} moedas? Acrescenta {coins} moedas a cada dia de jogo, por isso recuperas o custo em {count} dias de jogo. Isto não pode ser desfeito."
  },
  treeAskNo: "Agora não",
  treeAskYes: "Fazer crescer",
  treeFull: "A tua árvore está totalmente crescida.",
  treeReset: "Novo dia em {time}",
  treeOnCard: "Árvore de dominó: {name}",
  treeError: "Não foi possível fazer isso agora. Tenta novamente."
} as const satisfies TreeMessages;
