import type { TeamNewsMessages } from "./types";

export const nl = {
  crestWaiting: {
    one: "{team}: {count} verzoek",
    other: "{team}: {count} verzoeken"
  },
  crestNew: "{team}: iets nieuws",
  newInTeams: {
    one: "{count} nieuw in Teams",
    other: "{count} nieuw in Teams"
  },
  newLetters: {
    one: "{count} nieuw bericht",
    other: "{count} nieuwe berichten"
  },
  newOfAll: {
    one: "{count} nieuw",
    other: "{count} nieuw"
  },
  wrote: "{name} heeft iets in Teams geschreven",
  sentLetter: "{name} heeft je een bericht gestuurd",
  asksFor: "{name} vraagt om {coins}",
  wantsToJoin: "{name} wil lid worden",
  received: "Je hebt {coins} ontvangen",
  declined: "Je verzoek is afgewezen",
  expired: "Je verzoek is verlopen",
  notAccepted: "{team} heeft je niet toegelaten",
  reasonGiven: "Reden: {reason}",
  youAreIn: "Je zit nu bij {team}",
  youWereRemoved: "Je bent verwijderd uit {team}",
  youAreLeader: "Je bent nu de aanvoerder",
  joined: "{name} is lid geworden van het team",
  left: "{name} heeft het team verlaten",
  removed: "{name} is uit het team verwijderd",
  newLeader: "{name} is nu de aanvoerder",
  deposited: "{name} stort {coins} in de kas",
  gave: "{by} heeft {coins} aan {name} gegeven",
  invested: "{name} heeft {coins} in het kristal geïnvesteerd",
  eventLevel: "Het kristal heeft level {level} bereikt",
  nextPays: "Level {next} keert tot {coins} per dag uit aan de kas",
  levelPays: "Level {level}: tot {now} per dag, was {before}",
  disbanding: {
    one: "{team} sluit over {count} dag",
    other: "{team} sluit over {count} dagen"
  },
  disbandingOff: "{team} blijft",
  noticesSwitch: "Meldingen over teams en berichten",
  noticesSwitchFirst: "Meldingen over teams",
  eyeButton: "Steen onthullen",
  eyePick: "Kies een steen van een tegenstander",
  eyeBack: "Steen {nth} van {name} onthullen",
  eyeSeen: "{name} heeft {tile}",
  eyeOpenedOther: "Een steen van {name} is onthuld",
  eyeOpenedYours: "Je steen {tile} is onthuld",
  eyeUsed: "Je hebt deze ronde al een steen onthuld.",
  eyeChangedBid: "Met het Oog: {now} bieden in plaats van {before}",
  eyeChangedPlay: "Met het Oog: {now} in plaats van {before}",
  eyeNotYourTurn: "Je kunt alleen een steen onthullen als jij aan de beurt bent.",
  eyeGone: "Deze steen kan niet meer worden onthuld."
} as const satisfies TeamNewsMessages;
