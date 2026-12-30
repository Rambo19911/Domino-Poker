import type { TeamNewsMessages } from "./types";

export const sv = {
  crestWaiting: {
    one: "{team}: {count} förfrågan",
    other: "{team}: {count} förfrågningar"
  },
  crestNew: "{team}: något nytt",
  newInTeams: {
    one: "{count} nytt i Teams",
    other: "{count} nya i Teams"
  },
  newLetters: {
    one: "{count} nytt meddelande",
    other: "{count} nya meddelanden"
  },
  newOfAll: {
    one: "{count} nytt",
    other: "{count} nya"
  },
  wrote: "{name} skrev i Teams",
  sentLetter: "{name} skickade dig ett meddelande",
  asksFor: "{name} begär {coins}",
  wantsToJoin: "{name} vill gå med",
  received: "Du fick {coins}",
  declined: "Din förfrågan avböjdes",
  expired: "Din förfrågan har gått ut",
  notAccepted: "{team} tog inte in dig",
  reasonGiven: "Anledning: {reason}",
  youAreIn: "Du är nu med i {team}",
  youWereRemoved: "Du togs bort från {team}",
  youAreLeader: "Du är lagledare nu",
  joined: "{name} gick med i laget",
  left: "{name} lämnade laget",
  removed: "{name} togs bort från laget",
  newLeader: "{name} är lagledare nu",
  deposited: "{name} satte in {coins} i kassan",
  gave: "{by} gav {coins} till {name}",
  invested: "{name} investerade {coins} i kristallen",
  eventLevel: "Kristallen nådde nivå {level}",
  nextPays: "Nivå {next} ger kassan upp till {coins} per dag",
  levelPays: "Nivå {level}: högst {now} per dag, förut {before}",
  disbanding: {
    one: "{team} stängs om {count} dag",
    other: "{team} stängs om {count} dagar"
  },
  disbandingOff: "{team} blir kvar",
  noticesSwitch: "Notiser om lag och meddelanden",
  noticesSwitchFirst: "Notiser om lag",
  eyeButton: "Avslöja en bricka",
  eyePick: "Välj en bricka hos en annan spelare",
  eyeBack: "Avslöja bricka {nth} hos {name}",
  eyeSeen: "{name} har {tile}",
  eyeOpenedOther: "En bricka hos {name} avslöjades",
  eyeOpenedYours: "Din bricka {tile} avslöjades",
  eyeUsed: "Du har redan avslöjat en bricka den här ronden.",
  eyeChangedBid: "Med Ögat: buda {now} istället för {before}",
  eyeChangedPlay: "Med Ögat: {now} istället för {before}",
  eyeNotYourTurn: "Du kan bara avslöja en bricka när det är din tur.",
  eyeGone: "Den här brickan kan inte längre avslöjas."
} as const satisfies TeamNewsMessages;
