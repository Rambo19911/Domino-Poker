import type { TeamNewsMessages } from "./types";

export const hu = {
  crestWaiting: {
    one: "{team}: {count} kérelem",
    other: "{team}: {count} kérelem"
  },
  crestNew: "{team}: újdonság",
  newInTeams: {
    one: "{count} új a Teamsben",
    other: "{count} új a Teamsben"
  },
  newLetters: {
    one: "{count} új üzenet",
    other: "{count} új üzenet"
  },
  newOfAll: {
    one: "{count} új",
    other: "{count} új"
  },
  wrote: "{name} írt a Teamsben",
  sentLetter: "{name} üzenetet küldött neked",
  asksFor: "{name} ennyit kér: {coins}",
  wantsToJoin: "{name} csatlakozni szeretne",
  received: "Ennyit kaptál: {coins}",
  declined: "A kérelmedet elutasították",
  expired: "A kérelmed lejárt",
  notAccepted: "A(z) {team} csapat nem vett fel",
  reasonGiven: "Indoklás: {reason}",
  youAreIn: "Mostantól a(z) {team} tagja vagy",
  youWereRemoved: "Eltávolítottak a(z) {team} csapatból",
  youAreLeader: "Mostantól te vagy a kapitány",
  joined: "{name} csatlakozott a csapathoz",
  left: "{name} kilépett a csapatból",
  removed: "Eltávolították a csapatból: {name}",
  newLeader: "Mostantól {name} a kapitány",
  deposited: "{name} ennyit tett a kasszába: {coins}",
  gave: "{by} ennyit adott {name} részére: {coins}",
  invested: "{name} ennyit fektetett a kristályba: {coins}",
  eventLevel: "A kristály {level}. szintre lépett",
  nextPays: "{next}. szinten napi legfeljebb {coins} kerül a kasszába",
  levelPays: "{level}. szint: napi max. {now}, eddig {before}",
  disbanding: {
    one: "A(z) {team} csapat {count} nap múlva bezár",
    other: "A(z) {team} csapat {count} nap múlva bezár"
  },
  disbandingOff: "A(z) {team} csapat marad",
  noticesSwitch: "Csapat- és üzenetértesítések",
  noticesSwitchFirst: "Csapatértesítések",
  eyeButton: "Kő felfedése",
  eyePick: "Válaszd ki egy ellenfél kövét",
  eyeBack: "{name} {nth}. kövének felfedése",
  eyeSeen: "{name} köve: {tile}",
  eyeOpenedOther: "{name} egyik kövét felfedték",
  eyeOpenedYours: "Felfedték a kövedet: {tile}",
  eyeUsed: "Ebben a körben már felfedtél egy követ.",
  eyeChangedBid: "A Szemmel: {before} helyett {now} bemondása",
  eyeChangedPlay: "A Szemmel: {before} helyett {now}",
  eyeNotYourTurn: "Csak akkor fedhetsz fel követ, amikor te jössz.",
  eyeGone: "Ezt a követ már nem lehet felfedni."
} as const satisfies TeamNewsMessages;
