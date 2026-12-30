import type { TeamNewsMessages } from "./types";

export const fr = {
  crestWaiting: {
    one: "{team} : {count} demande",
    other: "{team} : {count} demandes"
  },
  crestNew: "{team} : du nouveau",
  newInTeams: {
    one: "{count} message dans Teams",
    other: "{count} messages dans Teams"
  },
  newLetters: {
    one: "{count} nouveau message",
    other: "{count} nouveaux messages"
  },
  newOfAll: {
    one: "{count} nouveau message",
    other: "{count} nouveaux messages"
  },
  wrote: "{name} a écrit dans Teams",
  sentLetter: "{name} vous a envoyé un message",
  asksFor: "{name} demande {coins}",
  wantsToJoin: "{name} veut rejoindre l'équipe",
  received: "Vous avez reçu {coins}",
  declined: "Votre demande a été refusée",
  expired: "Votre demande a expiré",
  notAccepted: "{team} n'a pas accepté votre demande",
  reasonGiven: "Raison : {reason}",
  youAreIn: "Vous avez rejoint {team}",
  youWereRemoved: "Vous avez été retiré de {team}",
  youAreLeader: "Vous devenez capitaine",
  joined: "{name} a rejoint l'équipe",
  left: "{name} a quitté l'équipe",
  removed: "Le capitaine a retiré {name}",
  newLeader: "{name} est maintenant capitaine",
  deposited: "{name} a mis {coins} dans la caisse",
  gave: "{by} a donné {coins} à {name}",
  invested: "{name} a investi {coins} dans le cristal",
  eventLevel: "Le cristal a atteint le niveau {level}",
  nextPays: "Le niveau {next} verse jusqu'à {coins} par jour dans la caisse",
  levelPays: "Niveau {level} : {now}/jour max (avant : {before})",
  disbanding: {
    one: "{team} ferme dans {count} jour",
    other: "{team} ferme dans {count} jours"
  },
  disbandingOff: "{team} continue",
  noticesSwitch: "Notifications d'équipe et de messages",
  noticesSwitchFirst: "Notifications d'équipe",
  eyeButton: "Révéler une tuile",
  eyePick: "Choisissez une tuile d'un autre joueur",
  eyeBack: "Révéler la tuile {nth} de {name}",
  eyeSeen: "{name} a la tuile {tile}",
  eyeOpenedOther: "Une tuile de {name} a été révélée",
  eyeOpenedYours: "Votre tuile {tile} a été révélée",
  eyeUsed: "Vous avez déjà révélé une tuile pendant cette manche.",
  eyeChangedBid: "Avec l'Œil : annoncer {now} au lieu de {before}",
  eyeChangedPlay: "Avec l'Œil : {now} au lieu de {before}",
  eyeNotYourTurn: "Vous ne pouvez révéler une tuile qu'à votre tour.",
  eyeGone: "Cette tuile ne peut plus être révélée."
} as const satisfies TeamNewsMessages;
