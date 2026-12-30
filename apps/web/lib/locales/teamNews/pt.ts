import type { TeamNewsMessages } from "./types";

export const pt = {
  crestWaiting: {
    one: "{team}: {count} pedido",
    other: "{team}: {count} pedidos"
  },
  crestNew: "{team}: há novidades",
  newInTeams: {
    one: "{count} nova no Teams",
    other: "{count} novas no Teams"
  },
  newLetters: {
    one: "{count} nova mensagem",
    other: "{count} novas mensagens"
  },
  newOfAll: {
    one: "{count} nova",
    other: "{count} novas"
  },
  wrote: "{name} escreveu no Teams",
  sentLetter: "{name} enviou-te uma mensagem",
  asksFor: "{name} pede {coins}",
  wantsToJoin: "{name} quer entrar",
  received: "Recebeste {coins}",
  declined: "O teu pedido foi recusado",
  expired: "O teu pedido expirou",
  notAccepted: "A equipa {team} não te aceitou",
  reasonGiven: "Motivo: {reason}",
  youAreIn: "Agora estás na equipa {team}",
  youWereRemoved: "Removeram-te da equipa {team}",
  youAreLeader: "Agora és capitão",
  joined: "{name} entrou na equipa",
  left: "{name} saiu da equipa",
  removed: "O capitão removeu {name} da equipa",
  newLeader: "{name} é agora capitão",
  deposited: "{name} depositou {coins} no cofre",
  gave: "{by} deu {coins} a {name}",
  invested: "{name} investiu {coins} no cristal",
  eventLevel: "O cristal chegou ao nível {level}",
  nextPays: "O nível {next} paga até {coins} por dia para o cofre",
  levelPays: "Nível {level}: até {now} por dia, antes {before}",
  disbanding: {
    one: "A equipa {team} fecha daqui a {count} dia",
    other: "A equipa {team} fecha daqui a {count} dias"
  },
  disbandingOff: "A equipa {team} continua",
  noticesSwitch: "Avisos sobre equipas e mensagens",
  noticesSwitchFirst: "Avisos sobre equipas",
  eyeButton: "Revelar peça",
  eyePick: "Escolhe uma peça de um adversário",
  eyeBack: "Revelar a peça {nth} de {name}",
  eyeSeen: "{name} tem {tile}",
  eyeOpenedOther: "Uma peça de {name} foi revelada",
  eyeOpenedYours: "A tua peça {tile} foi revelada",
  eyeUsed: "Já revelaste uma peça nesta ronda.",
  eyeChangedBid: "Com o Olho: apostar {now} em vez de {before}",
  eyeChangedPlay: "Com o Olho: {now} em vez de {before}",
  eyeNotYourTurn: "Só podes revelar uma peça na tua vez.",
  eyeGone: "Esta peça já não pode ser revelada."
} as const satisfies TeamNewsMessages;
