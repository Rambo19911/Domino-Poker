import type { TeamNewsMessages } from "./types";

export const no = {
  crestWaiting: {
    one: "{team}: {count} forespørsel",
    other: "{team}: {count} forespørsler"
  },
  crestNew: "{team}: noe nytt",
  newInTeams: {
    one: "{count} ny i Teams",
    other: "{count} nye i Teams"
  },
  newLetters: {
    one: "{count} ny melding",
    other: "{count} nye meldinger"
  },
  newOfAll: {
    one: "{count} ny",
    other: "{count} nye"
  },
  wrote: "{name} skrev i Teams",
  sentLetter: "{name} sendte deg en melding",
  asksFor: "{name} ber om {coins}",
  wantsToJoin: "{name} vil bli med",
  received: "Du fikk {coins}",
  declined: "Forespørselen din ble avslått",
  expired: "Forespørselen din har utløpt",
  notAccepted: "{team} tok deg ikke inn",
  reasonGiven: "Grunn: {reason}",
  youAreIn: "Du er nå i {team}",
  youWereRemoved: "Du ble fjernet fra {team}",
  youAreLeader: "Du er kaptein nå",
  joined: "{name} ble med i laget",
  left: "{name} forlot laget",
  removed: "{name} ble fjernet fra laget",
  newLeader: "{name} er kaptein nå",
  deposited: "{name} satte inn {coins} i kassen",
  gave: "{by} ga {coins} til {name}",
  invested: "{name} investerte {coins} i krystallen",
  eventLevel: "Krystallen nådde nivå {level}",
  nextPays: "Nivå {next} gir kassen opptil {coins} per dag",
  levelPays: "Nivå {level}: opptil {now} per dag, før {before}",
  disbanding: {
    one: "{team} legges ned om {count} dag",
    other: "{team} legges ned om {count} dager"
  },
  disbandingOff: "{team} består",
  noticesSwitch: "Varsler om lag og meldinger",
  noticesSwitchFirst: "Varsler om lag",
  eyeButton: "Avslør en brikke",
  eyePick: "Velg en brikke hos en annen spiller",
  eyeBack: "Avslør brikke {nth} hos {name}",
  eyeSeen: "{name} har {tile}",
  eyeOpenedOther: "En brikke hos {name} ble avslørt",
  eyeOpenedYours: "Brikken din {tile} ble avslørt",
  eyeUsed: "Du har allerede avslørt en brikke denne runden.",
  eyeChangedBid: "Med Øyet: meld {now} i stedet for {before}",
  eyeChangedPlay: "Med Øyet: {now} i stedet for {before}",
  eyeNotYourTurn: "Du kan bare avsløre en brikke når det er din tur.",
  eyeGone: "Denne brikken kan ikke avsløres lenger."
} as const satisfies TeamNewsMessages;
