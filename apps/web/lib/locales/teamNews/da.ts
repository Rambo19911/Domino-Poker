import type { TeamNewsMessages } from "./types";

export const da = {
  crestWaiting: {
    one: "{team}: {count} anmodning",
    other: "{team}: {count} anmodninger"
  },
  crestNew: "{team}: noget nyt",
  newInTeams: {
    one: "{count} ny i Teams",
    other: "{count} nye i Teams"
  },
  newLetters: {
    one: "{count} ny besked",
    other: "{count} nye beskeder"
  },
  newOfAll: {
    one: "{count} ny",
    other: "{count} nye"
  },
  wrote: "{name} skrev i Teams",
  sentLetter: "{name} sendte dig en besked",
  asksFor: "{name} beder om {coins}",
  wantsToJoin: "{name} vil gerne være med",
  received: "Du modtog {coins}",
  declined: "Din anmodning blev afvist",
  expired: "Din anmodning er udløbet",
  notAccepted: "{team} optog dig ikke",
  reasonGiven: "Årsag: {reason}",
  youAreIn: "Du er nu med i {team}",
  youWereRemoved: "Du blev fjernet fra {team}",
  youAreLeader: "Du er nu kaptajn",
  joined: "{name} sluttede sig til holdet",
  left: "{name} forlod holdet",
  removed: "{name} blev fjernet fra holdet",
  newLeader: "{name} er nu kaptajn",
  deposited: "{name} indbetalte {coins} til kassen",
  gave: "{by} gav {coins} til {name}",
  invested: "{name} satte {coins} i krystallen",
  eventLevel: "Krystallen nåede niveau {level}",
  nextPays: "Niveau {next} giver kassen op til {coins} om dagen",
  levelPays: "Niveau {level}: op til {now} pr. dag, før {before}",
  disbanding: {
    one: "{team} lukker om {count} dag",
    other: "{team} lukker om {count} dage"
  },
  disbandingOff: "{team} består",
  noticesSwitch: "Notifikationer om hold og beskeder",
  noticesSwitchFirst: "Notifikationer om hold",
  eyeButton: "Afslør en brik",
  eyePick: "Vælg en brik hos en anden spiller",
  eyeBack: "Afslør brik {nth} hos {name}",
  eyeSeen: "{name} har {tile}",
  eyeOpenedOther: "En brik hos {name} blev afsløret",
  eyeOpenedYours: "Din brik {tile} blev afsløret",
  eyeUsed: "Du har allerede afsløret en brik i denne runde.",
  eyeChangedBid: "Med Øjet: meld {now} i stedet for {before}",
  eyeChangedPlay: "Med Øjet: {now} i stedet for {before}",
  eyeNotYourTurn: "Du kan kun afsløre en brik, når det er din tur.",
  eyeGone: "Denne brik kan ikke længere afsløres."
} as const satisfies TeamNewsMessages;
