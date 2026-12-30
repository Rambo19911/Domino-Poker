import type { TeamNewsMessages } from "./types";

export const es = {
  crestWaiting: {
    one: "{team}: {count} solicitud",
    other: "{team}: {count} solicitudes"
  },
  crestNew: "{team}: hay novedades",
  newInTeams: {
    one: "{count} nuevo en Teams",
    other: "{count} nuevos en Teams"
  },
  newLetters: {
    one: "{count} mensaje nuevo",
    other: "{count} mensajes nuevos"
  },
  newOfAll: {
    one: "{count} nuevo",
    other: "{count} nuevos"
  },
  wrote: "{name} escribió en Teams",
  sentLetter: "{name} te envió un mensaje",
  asksFor: "{name} pide {coins}",
  wantsToJoin: "{name} quiere unirse",
  received: "Recibiste {coins}",
  declined: "Se rechazó tu solicitud",
  expired: "Tu solicitud caducó",
  notAccepted: "{team} no te aceptó",
  reasonGiven: "Motivo: {reason}",
  youAreIn: "Ahora estás en {team}",
  youWereRemoved: "Te eliminaron de {team}",
  youAreLeader: "Ahora eres líder",
  joined: "{name} se unió al equipo",
  left: "{name} salió del equipo",
  removed: "Se eliminó a {name} del equipo",
  newLeader: "Ahora {name} es líder",
  deposited: "{name} depositó {coins} en el banco",
  gave: "{by} dio {coins} a {name}",
  invested: "{name} invirtió {coins} en el cristal",
  eventLevel: "El cristal llegó al nivel {level}",
  nextPays: "El nivel {next} paga al banco hasta {coins} al día",
  levelPays: "Nivel {level}: hasta {now} al día, antes {before}",
  disbanding: {
    one: "{team} cierra en {count} día",
    other: "{team} cierra en {count} días"
  },
  disbandingOff: "{team} sigue",
  noticesSwitch: "Avisos de equipos y mensajes",
  noticesSwitchFirst: "Avisos de equipos",
  eyeButton: "Destapar una ficha",
  eyePick: "Elige una ficha de otro jugador",
  eyeBack: "Destapar la ficha {nth} de {name}",
  eyeSeen: "{name} tiene {tile}",
  eyeOpenedOther: "Se destapó una ficha de {name}",
  eyeOpenedYours: "Se destapó tu ficha {tile}",
  eyeUsed: "Ya destapaste una ficha en esta ronda.",
  eyeChangedBid: "Con el Ojo: anunciar {now} en vez de {before}",
  eyeChangedPlay: "Con el Ojo: {now} en vez de {before}",
  eyeNotYourTurn: "Solo puedes destapar una ficha en tu turno.",
  eyeGone: "Esta ficha ya no se puede destapar."
} as const satisfies TeamNewsMessages;
