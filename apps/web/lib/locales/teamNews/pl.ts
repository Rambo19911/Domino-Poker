import type { TeamNewsMessages } from "./types";

export const pl = {
  crestWaiting: {
    one: "{team}: {count} prośba",
    few: "{team}: {count} prośby",
    many: "{team}: {count} próśb",
    other: "{team}: {count} próśb"
  },
  crestNew: "{team}: coś nowego",
  newInTeams: {
    one: "{count} nowa wiadomość w Teams",
    few: "{count} nowe wiadomości w Teams",
    many: "{count} nowych wiadomości w Teams",
    other: "{count} nowych wiadomości w Teams"
  },
  newLetters: {
    one: "{count} nowa wiadomość",
    few: "{count} nowe wiadomości",
    many: "{count} nowych wiadomości",
    other: "{count} nowych wiadomości"
  },
  newOfAll: {
    one: "{count} nowa wiadomość",
    few: "{count} nowe wiadomości",
    many: "{count} nowych wiadomości",
    other: "{count} nowych wiadomości"
  },
  wrote: "{name} pisze w Teams",
  sentLetter: "{name} wysyła Ci wiadomość",
  asksFor: "{name} prosi o {coins}",
  wantsToJoin: "{name} chce dołączyć",
  received: "Otrzymujesz {coins}",
  declined: "Odrzucono Twoją prośbę",
  expired: "Twoja prośba wygasła",
  notAccepted: "Drużyna {team} Cię nie przyjęła",
  reasonGiven: "Powód: {reason}",
  youAreIn: "Jesteś teraz w drużynie {team}",
  youWereRemoved: "Usunięto Cię z drużyny {team}",
  youAreLeader: "Jesteś teraz kapitanem",
  joined: "{name} dołącza do drużyny",
  left: "{name} opuszcza drużynę",
  removed: "Usunięto gracza {name} z drużyny",
  newLeader: "{name} jest teraz kapitanem",
  deposited: "{name} wpłaca {coins} do skarbca",
  gave: "{by} przekazuje {coins} graczowi {name}",
  invested: "{name} inwestuje {coins} w kryształ",
  eventLevel: "Kryształ osiągnął poziom {level}",
  nextPays: "Poziom {next} wypłaca do skarbca maks. {coins} dziennie",
  levelPays: "Poziom {level}: do {now} dziennie, było {before}",
  disbanding: {
    one: "{team}: zamknięcie za {count} dzień",
    few: "{team}: zamknięcie za {count} dni",
    many: "{team}: zamknięcie za {count} dni",
    other: "{team}: zamknięcie za {count} dni"
  },
  disbandingOff: "Drużyna {team} zostaje",
  noticesSwitch: "Powiadomienia o drużynach i wiadomościach",
  noticesSwitchFirst: "Powiadomienia o drużynach",
  eyeButton: "Odkryj kostkę",
  eyePick: "Wybierz kostkę innego gracza",
  eyeBack: "Odkryj kostkę nr {nth} gracza {name}",
  eyeSeen: "{name} ma {tile}",
  eyeOpenedOther: "Odkryto kostkę gracza {name}",
  eyeOpenedYours: "Odkryto Twoją kostkę {tile}",
  eyeUsed: "W tej rundzie nie możesz już odkryć kostki.",
  eyeChangedBid: "Z Okiem: deklaracja {now} zamiast {before}",
  eyeChangedPlay: "Z Okiem: {now} zamiast {before}",
  eyeNotYourTurn: "Możesz odkryć kostkę tylko w swoim ruchu.",
  eyeGone: "Tej kostki nie można już odkryć."
} as const satisfies TeamNewsMessages;
