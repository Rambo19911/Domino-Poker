import type { TeamNewsMessages } from "./types";

export const it = {
  crestWaiting: {
    one: "{team}: {count} richiesta",
    other: "{team}: {count} richieste"
  },
  crestNew: "{team}: novità",
  newInTeams: {
    one: "{count} nuovo messaggio in Teams",
    other: "{count} nuovi messaggi in Teams"
  },
  newLetters: {
    one: "{count} nuovo messaggio",
    other: "{count} nuovi messaggi"
  },
  newOfAll: {
    one: "{count} nuovo messaggio",
    other: "{count} nuovi messaggi"
  },
  wrote: "{name} ha scritto in Teams",
  sentLetter: "{name} ti ha inviato un messaggio",
  asksFor: "{name} chiede {coins}",
  wantsToJoin: "{name} vuole unirsi",
  received: "Hai ricevuto {coins}",
  declined: "La tua richiesta è stata rifiutata",
  expired: "La tua richiesta è scaduta",
  notAccepted: "{team} non ha accettato la tua richiesta",
  reasonGiven: "Motivo: {reason}",
  youAreIn: "Ora fai parte di {team}",
  youWereRemoved: "Ti hanno rimosso da {team}",
  youAreLeader: "Ora sei capitano",
  joined: "{name} entra nella squadra",
  left: "{name} ha lasciato la squadra",
  removed: "Rimozione di {name} dalla squadra",
  newLeader: "{name} è ora capitano",
  deposited: "{name} versa {coins} in cassa",
  gave: "{by} ha dato {coins} a {name}",
  invested: "{name} ha investito {coins} nel cristallo",
  eventLevel: "Il cristallo ha raggiunto il livello {level}",
  nextPays: "Il livello {next} versa in cassa fino a {coins} al giorno",
  levelPays: "Liv. {level}: fino a {now} al giorno, prima {before}",
  disbanding: {
    one: "{team} chiude tra {count} giorno",
    other: "{team} chiude tra {count} giorni"
  },
  disbandingOff: "{team} resta",
  noticesSwitch: "Avvisi su squadre e messaggi",
  noticesSwitchFirst: "Avvisi sulle squadre",
  eyeButton: "Scopri una tessera",
  eyePick: "Scegli una tessera di un avversario",
  eyeBack: "Scopri la tessera {nth} di {name}",
  eyeSeen: "{name} ha {tile}",
  eyeOpenedOther: "Una tessera di {name} è stata scoperta",
  eyeOpenedYours: "La tua tessera {tile} è stata scoperta",
  eyeUsed: "Hai già scoperto una tessera in questa mano.",
  eyeChangedBid: "Con l'Occhio: dichiarare {now} invece di {before}",
  eyeChangedPlay: "Con l'Occhio: {now} invece di {before}",
  eyeNotYourTurn: "Puoi scoprire una tessera solo quando tocca a te.",
  eyeGone: "Questa tessera non si può più scoprire."
} as const satisfies TeamNewsMessages;
