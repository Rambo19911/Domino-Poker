import type { TeamNewsMessages } from "./types";

export const cs = {
  crestWaiting: {
    one: "{team}: {count} žádost",
    few: "{team}: {count} žádosti",
    other: "{team}: {count} žádostí"
  },
  crestNew: "{team}: něco nového",
  newInTeams: {
    one: "{count} nová v Teams",
    few: "{count} nové v Teams",
    other: "{count} nových v Teams"
  },
  newLetters: {
    one: "{count} nová zpráva",
    few: "{count} nové zprávy",
    other: "{count} nových zpráv"
  },
  newOfAll: {
    one: "{count} nová",
    few: "{count} nové",
    other: "{count} nových"
  },
  wrote: "{name} píše v Teams",
  sentLetter: "{name} vám posílá zprávu",
  asksFor: "{name} žádá o {coins}",
  wantsToJoin: "{name} žádá o vstup",
  received: "Dostáváte {coins}",
  declined: "Vaše žádost byla odmítnuta",
  expired: "Vaše žádost vypršela",
  notAccepted: "Tým {team} vás nepřijal",
  reasonGiven: "Důvod: {reason}",
  youAreIn: "Nyní jste v týmu {team}",
  youWereRemoved: "Odebrali vás z týmu {team}",
  youAreLeader: "Nyní jste kapitánem",
  joined: "{name} vstupuje do týmu",
  left: "{name} opouští tým",
  removed: "Odebrání z týmu: {name}",
  newLeader: "{name} je nyní kapitánem",
  deposited: "{name} vkládá {coins} do pokladny",
  gave: "{by} vyplácí {coins} hráči {name}",
  invested: "{name} investuje {coins} do krystalu",
  eventLevel: "Krystal dosáhl úrovně {level}",
  nextPays: "Úroveň {next} vyplácí do pokladny až {coins} denně",
  levelPays: "Úroveň {level}: až {now} denně, dříve {before}",
  disbanding: {
    one: "Tým {team} zanikne za {count} den",
    few: "Tým {team} zanikne za {count} dny",
    other: "Tým {team} zanikne za {count} dní"
  },
  disbandingOff: "Tým {team} zůstává",
  noticesSwitch: "Oznámení o týmech a zprávách",
  noticesSwitchFirst: "Oznámení o týmech",
  eyeButton: "Odkrýt kámen",
  eyePick: "Vyberte kámen jiného hráče",
  eyeBack: "Odkrýt {nth}. kámen hráče {name}",
  eyeSeen: "{name} má {tile}",
  eyeOpenedOther: "Kámen hráče {name} byl odkryt",
  eyeOpenedYours: "Váš kámen {tile} byl odkryt",
  eyeUsed: "V tomto kole už nemůžete odkrýt další kámen.",
  eyeChangedBid: "S Okem: sázka {now} místo {before}",
  eyeChangedPlay: "S Okem: {now} místo {before}",
  eyeNotYourTurn: "Kámen můžete odkrýt, jen když jste na tahu.",
  eyeGone: "Tento kámen už nelze odkrýt."
} as const satisfies TeamNewsMessages;
