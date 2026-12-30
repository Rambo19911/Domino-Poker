import type { TeamNewsMessages } from "./types";

export const de = {
  crestWaiting: {
    one: "{team}: {count} Anfrage",
    other: "{team}: {count} Anfragen"
  },
  crestNew: "{team}: etwas Neues",
  newInTeams: {
    one: "{count} neue Nachricht in Teams",
    other: "{count} neue Nachrichten in Teams"
  },
  newLetters: {
    one: "{count} neue Nachricht",
    other: "{count} neue Nachrichten"
  },
  newOfAll: {
    one: "{count} neue Nachricht",
    other: "{count} neue Nachrichten"
  },
  wrote: "{name} hat in Teams geschrieben",
  sentLetter: "{name} hat dir eine Nachricht geschickt",
  asksFor: "{name} bittet um {coins}",
  wantsToJoin: "{name} möchte beitreten",
  received: "Du hast {coins} erhalten",
  declined: "Anfrage abgelehnt",
  expired: "Deine Anfrage ist abgelaufen",
  notAccepted: "{team} hat dich nicht aufgenommen",
  reasonGiven: "Grund: {reason}",
  youAreIn: "Du bist jetzt bei {team}",
  youWereRemoved: "Du wurdest aus {team} entfernt",
  youAreLeader: "Du bist jetzt Kapitän",
  joined: "{name} ist dem Team beigetreten",
  left: "{name} hat das Team verlassen",
  removed: "{name} wurde aus dem Team entfernt",
  newLeader: "{name} ist jetzt Kapitän",
  deposited: "{name} legt {coins} in die Kasse",
  gave: "{by} hat {coins} an {name} gegeben",
  invested: "{name} steckt {coins} in den Kristall",
  eventLevel: "Der Kristall hat Stufe {level} erreicht",
  nextPays: "Stufe {next} zahlt bis zu {coins} am Tag in die Kasse",
  levelPays: "Stufe {level}: bis zu {now} am Tag, zuvor {before}",
  disbanding: {
    one: "{team} schließt in {count} Tag",
    other: "{team} schließt in {count} Tagen"
  },
  disbandingOff: "{team} bleibt",
  noticesSwitch: "Hinweise zu Teams und Nachrichten",
  noticesSwitchFirst: "Hinweise zu Teams",
  eyeButton: "Stein aufdecken",
  eyePick: "Wähle einen Stein eines anderen Spielers",
  eyeBack: "Stein {nth} von {name} aufdecken",
  eyeSeen: "{name} hat {tile}",
  eyeOpenedOther: "Ein Stein von {name} wurde aufgedeckt",
  eyeOpenedYours: "Dein Stein {tile} wurde aufgedeckt",
  eyeUsed: "Du hast in dieser Runde bereits einen Stein aufgedeckt.",
  eyeChangedBid: "Mit dem Auge: {now} statt {before} ansagen",
  eyeChangedPlay: "Mit dem Auge: {now} statt {before}",
  eyeNotYourTurn: "Du kannst einen Stein nur aufdecken, wenn du dran bist.",
  eyeGone: "Dieser Stein kann nicht mehr aufgedeckt werden."
} as const satisfies TeamNewsMessages;
