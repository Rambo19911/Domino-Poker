import type { TeamNewsMessages } from "./types";

export const ro = {
  crestWaiting: {
    one: "{team}: {count} cerere",
    few: "{team}: {count} cereri",
    other: "{team}: {count} de cereri"
  },
  crestNew: "{team}: ceva nou",
  newInTeams: {
    one: "{count} mesaj nou în Teams",
    few: "{count} mesaje noi în Teams",
    other: "{count} de mesaje noi în Teams"
  },
  newLetters: {
    one: "{count} mesaj nou",
    few: "{count} mesaje noi",
    other: "{count} de mesaje noi"
  },
  newOfAll: {
    one: "{count} mesaj nou",
    few: "{count} mesaje noi",
    other: "{count} de mesaje noi"
  },
  wrote: "{name} a scris în Teams",
  sentLetter: "{name} ți-a trimis un mesaj",
  asksFor: "{name} cere {coins}",
  wantsToJoin: "{name} vrea să intre",
  received: "Ai primit {coins}",
  declined: "Cererea ta a fost refuzată",
  expired: "Cererea ta a expirat",
  notAccepted: "{team} nu te-a acceptat",
  reasonGiven: "Motiv: {reason}",
  youAreIn: "Acum ești în {team}",
  youWereRemoved: "Căpitanul te-a eliminat din {team}",
  youAreLeader: "Acum ești căpitan",
  joined: "{name} a intrat în echipă",
  left: "{name} a părăsit echipa",
  removed: "Eliminare din echipă: {name}",
  newLeader: "{name} este acum căpitan",
  deposited: "{name} a depus {coins} în vistierie",
  gave: "{by} i-a oferit {coins} jucătorului {name}",
  invested: "{name} a investit {coins} în cristal",
  eventLevel: "Cristalul a ajuns la nivelul {level}",
  nextPays: "Nivelul {next} plătește în vistierie până la {coins} pe zi",
  levelPays: "Nivel {level}: până la {now}/zi, anterior {before}",
  disbanding: {
    one: "{team} se închide peste {count} zi",
    few: "{team} se închide peste {count} zile",
    other: "{team} se închide peste {count} de zile"
  },
  disbandingOff: "{team} rămâne",
  noticesSwitch: "Notificări pentru echipe și mesaje",
  noticesSwitchFirst: "Notificări pentru echipe",
  eyeButton: "Dezvăluie o piesă",
  eyePick: "Alege o piesă a unui adversar",
  eyeBack: "Dezvăluie piesa {nth} a jucătorului {name}",
  eyeSeen: "{name} are {tile}",
  eyeOpenedOther: "O piesă a jucătorului {name} a fost dezvăluită",
  eyeOpenedYours: "Piesa ta {tile} a fost dezvăluită",
  eyeUsed: "Ai dezvăluit deja o piesă în această rundă.",
  eyeChangedBid: "Cu Ochiul: anunț {now} în loc de {before}",
  eyeChangedPlay: "Cu Ochiul: {now} în loc de {before}",
  eyeNotYourTurn: "Poți dezvălui o piesă doar când este rândul tău.",
  eyeGone: "Această piesă nu mai poate fi dezvăluită."
} as const satisfies TeamNewsMessages;
