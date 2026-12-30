import type { TeamNewsMessages } from "./types";

export const fi = {
  crestWaiting: {
    one: "{team}: {count} pyyntö",
    other: "{team}: {count} pyyntöä"
  },
  crestNew: "{team}: jotain uutta",
  newInTeams: {
    one: "{count} uusi Teamsissä",
    other: "{count} uutta Teamsissä"
  },
  newLetters: {
    one: "{count} uusi viesti",
    other: "{count} uutta viestiä"
  },
  newOfAll: {
    one: "{count} uusi",
    other: "{count} uutta"
  },
  wrote: "{name} kirjoitti Teamsissä",
  sentLetter: "{name} lähetti sinulle viestin",
  asksFor: "{name} pyytää {coins}",
  wantsToJoin: "{name} haluaa liittyä",
  received: "Sait {coins}",
  declined: "Pyyntösi hylättiin",
  expired: "Pyyntösi on vanhentunut",
  notAccepted: "{team} ei hyväksynyt sinua",
  reasonGiven: "Syy: {reason}",
  youAreIn: "Olet nyt joukkueessa {team}",
  youWereRemoved: "Sinut poistettiin joukkueesta {team}",
  youAreLeader: "Olet nyt kapteeni",
  joined: "{name} liittyi joukkueeseen",
  left: "{name} lähti joukkueesta",
  removed: "{name} poistettiin joukkueesta",
  newLeader: "{name} on nyt kapteeni",
  deposited: "{name} talletti kassaan {coins}",
  gave: "{by} antoi {coins} pelaajalle {name}",
  invested: "{name} sijoitti kristalliin {coins}",
  eventLevel: "Kristalli nousi tasolle {level}",
  nextPays: "Taso {next} tuottaa kassaan enintään {coins} päivässä",
  levelPays: "Taso {level}: enintään {now}/pv, aiemmin {before}",
  disbanding: {
    one: "{team} sulkeutuu {count} päivän kuluttua",
    other: "{team} sulkeutuu {count} päivän kuluttua"
  },
  disbandingOff: "{team} säilyy",
  noticesSwitch: "Joukkue- ja viesti-ilmoitukset",
  noticesSwitchFirst: "Joukkueilmoitukset",
  eyeButton: "Avaa laatta",
  eyePick: "Valitse toisen pelaajan laatta",
  eyeBack: "Avaa pelaajan {name} laatta {nth}",
  eyeSeen: "Pelaajalla {name} on {tile}",
  eyeOpenedOther: "Pelaajan {name} laatta avattiin",
  eyeOpenedYours: "Laattasi {tile} avattiin",
  eyeUsed: "Olet jo avannut laatan tällä kierroksella.",
  eyeChangedBid: "Silmän avulla: huuto {now}, ei {before}",
  eyeChangedPlay: "Silmän avulla: {now}, ei {before}",
  eyeNotYourTurn: "Voit avata laatan vain omalla vuorollasi.",
  eyeGone: "Tätä laattaa ei voi enää avata."
} as const satisfies TeamNewsMessages;
