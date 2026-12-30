import type { TeamNewsMessages } from "./types";

export const sk = {
  crestWaiting: {
    one: "{team}: {count} žiadosť",
    few: "{team}: {count} žiadosti",
    other: "{team}: {count} žiadostí"
  },
  crestNew: "{team}: niečo nové",
  newInTeams: {
    one: "{count} nová správa v Teams",
    few: "{count} nové správy v Teams",
    other: "{count} nových správ v Teams"
  },
  newLetters: {
    one: "{count} nová správa",
    few: "{count} nové správy",
    other: "{count} nových správ"
  },
  newOfAll: {
    one: "{count} nová správa",
    few: "{count} nové správy",
    other: "{count} nových správ"
  },
  wrote: "{name} píše v Teams",
  sentLetter: "{name} vám posiela správu",
  asksFor: "{name} žiada o {coins}",
  wantsToJoin: "{name} sa chce pridať",
  received: "Dostali ste {coins}",
  declined: "Vaša žiadosť bola odmietnutá",
  expired: "Vaša žiadosť vypršala",
  notAccepted: "Tím {team} vás neprijal",
  reasonGiven: "Dôvod: {reason}",
  youAreIn: "Teraz ste v tíme {team}",
  youWereRemoved: "Odstránili vás z tímu {team}",
  youAreLeader: "Teraz ste kapitánom",
  joined: "{name} sa pridáva do tímu",
  left: "{name} opúšťa tím",
  removed: "Odstránenie z tímu: {name}",
  newLeader: "{name} je teraz kapitánom",
  deposited: "{name} vkladá {coins} do pokladnice",
  gave: "{by} vypláca {coins} hráčovi {name}",
  invested: "{name} investuje {coins} do kryštálu",
  eventLevel: "Kryštál dosiahol úroveň {level}",
  nextPays: "Úroveň {next} vypláca do pokladnice až {coins} denne",
  levelPays: "Úroveň {level}: až {now} denne, predtým {before}",
  disbanding: {
    one: "Tím {team} zanikne o {count} deň",
    few: "Tím {team} zanikne o {count} dni",
    other: "Tím {team} zanikne o {count} dní"
  },
  disbandingOff: "Tím {team} zostáva",
  noticesSwitch: "Oznámenia o tímoch a správach",
  noticesSwitchFirst: "Oznámenia o tímoch",
  eyeButton: "Odkryť kameň",
  eyePick: "Vyberte kameň iného hráča",
  eyeBack: "Odkryť {nth}. kameň hráča {name}",
  eyeSeen: "{name} má {tile}",
  eyeOpenedOther: "Kameň hráča {name} bol odkrytý",
  eyeOpenedYours: "Váš kameň {tile} bol odkrytý",
  eyeUsed: "V tomto kole ste už odkryli kameň.",
  eyeChangedBid: "S Okom: hláška {now} namiesto {before}",
  eyeChangedPlay: "S Okom: {now} namiesto {before}",
  eyeNotYourTurn: "Kameň môžete odkryť, len keď ste na ťahu.",
  eyeGone: "Tento kameň už nemožno odkryť."
} as const satisfies TeamNewsMessages;
