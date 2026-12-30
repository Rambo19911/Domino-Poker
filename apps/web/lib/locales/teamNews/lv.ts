import type { TeamNewsMessages } from "./types";

export const lv = {
  crestWaiting: {
    zero: "{team}: {count} lūgumu",
    one: "{team}: {count} lūgums",
    other: "{team}: {count} lūgumi"
  },
  crestNew: "{team}: kaut kas jauns",
  newInTeams: {
    zero: "{count} jaunu ziņu sadaļā Teams",
    one: "{count} jauna ziņa sadaļā Teams",
    other: "{count} jaunas ziņas sadaļā Teams"
  },
  newLetters: {
    zero: "{count} jaunu vēstuļu",
    one: "{count} jauna vēstule",
    other: "{count} jaunas vēstules"
  },
  newOfAll: {
    zero: "{count} jaunu ziņu",
    one: "{count} jauna ziņa",
    other: "{count} jaunas ziņas"
  },
  wrote: "{name} uzrakstīja sadaļā Teams",
  sentLetter: "{name} atsūtīja tev vēstuli",
  asksFor: "{name} lūdz {coins}",
  wantsToJoin: "{name} vēlas pievienoties",
  received: "Tu saņēmi {coins}",
  declined: "Tavs lūgums tika noraidīts",
  expired: "Tavs lūgums ir beidzies",
  notAccepted: "Komanda {team} tevi nepieņēma",
  reasonGiven: "Iemesls: {reason}",
  youAreIn: "Tu tagad esi komandā {team}",
  youWereRemoved: "Tevi izslēdza no komandas {team}",
  youAreLeader: "Tagad tu vadi komandu",
  joined: "{name} pievienojās komandai",
  left: "{name} pameta komandu",
  removed: "No komandas izslēdza {name}",
  newLeader: "Tagad komandu vada {name}",
  deposited: "{name} iemaksāja bankā {coins}",
  gave: "{by} iedeva {coins} spēlētājam {name}",
  invested: "{name} ieguldīja kristālā {coins}",
  eventLevel: "Kristāls sasniedza {level}. līmeni",
  nextPays: "{next}. līmenis dod bankai līdz {coins} dienā",
  levelPays: "{level}. līmenis: līdz {now} dienā, bija {before}",
  disbanding: {
    zero: "{team} tiks slēgta pēc {count} dienām",
    one: "{team} tiks slēgta pēc {count} dienas",
    other: "{team} tiks slēgta pēc {count} dienām"
  },
  disbandingOff: "Komanda {team} paliek",
  noticesSwitch: "Paziņojumi par komandām un vēstulēm",
  noticesSwitchFirst: "Paziņojumi par komandām",
  eyeButton: "Atklāt kauliņu",
  eyePick: "Izvēlies cita spēlētāja kauliņu",
  eyeBack: "Atklāt spēlētāja {name} {nth}. kauliņu",
  eyeSeen: "Spēlētājam {name} ir {tile}",
  eyeOpenedOther: "Spēlētāja {name} kauliņš tika atklāts",
  eyeOpenedYours: "Tavs kauliņš {tile} tika atklāts",
  eyeUsed: "Šajā raundā tu jau atklāji kauliņu.",
  eyeChangedBid: "Ar Aci: solīt {now}, nevis {before}",
  eyeChangedPlay: "Ar Aci: {now}, nevis {before}",
  eyeNotYourTurn: "Kauliņu vari atklāt tikai savā gājienā.",
  eyeGone: "Šo kauliņu vairs nevar atklāt."
} as const satisfies TeamNewsMessages;
