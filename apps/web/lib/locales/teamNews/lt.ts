import type { TeamNewsMessages } from "./types";

export const lt = {
  crestWaiting: {
    one: "{team}: {count} prašymas",
    few: "{team}: {count} prašymai",
    other: "{team}: {count} prašymų"
  },
  crestNew: "{team}: kažkas naujo",
  newInTeams: {
    one: "{count} nauja „Teams“ pokalbyje",
    few: "{count} naujos „Teams“ pokalbyje",
    other: "{count} naujų „Teams“ pokalbyje"
  },
  newLetters: {
    one: "{count} nauja žinutė",
    few: "{count} naujos žinutės",
    other: "{count} naujų žinučių"
  },
  newOfAll: {
    one: "{count} nauja",
    few: "{count} naujos",
    other: "{count} naujų"
  },
  wrote: "{name} parašė „Teams“ pokalbyje",
  sentLetter: "{name} atsiuntė jums žinutę",
  asksFor: "{name} prašo {coins}",
  wantsToJoin: "{name} nori prisijungti",
  received: "Gavote {coins}",
  declined: "Jūsų prašymas atmestas",
  expired: "Jūsų prašymas nebegalioja",
  notAccepted: "Komanda „{team}“ jūsų nepriėmė",
  reasonGiven: "Priežastis: {reason}",
  youAreIn: "Dabar esate komandoje „{team}“",
  youWereRemoved: "Jus pašalino iš komandos „{team}“",
  youAreLeader: "Dabar esate kapitonas",
  joined: "{name} prisijungė prie komandos",
  left: "{name} paliko komandą",
  removed: "Narį {name} pašalino iš komandos",
  newLeader: "{name} dabar yra kapitonas",
  deposited: "{name} įnešė {coins} į iždą",
  gave: "{by} skyrė {coins} nariui {name}",
  invested: "{name} investavo {coins} į kristalą",
  eventLevel: "Kristalas pasiekė {level} lygį",
  nextPays: "{next} lygis į iždą išmoka iki {coins} per dieną",
  levelPays: "{level} lygis: iki {now} per dieną, buvo {before}",
  disbanding: {
    one: "„{team}“ užsidarys po {count} dienos",
    few: "„{team}“ užsidarys po {count} dienų",
    other: "„{team}“ užsidarys po {count} dienų"
  },
  disbandingOff: "Komanda „{team}“ lieka",
  noticesSwitch: "Pranešimai apie komandas ir žinutes",
  noticesSwitchFirst: "Pranešimai apie komandas",
  eyeButton: "Atversti kauliuką",
  eyePick: "Pasirinkite kito žaidėjo kauliuką",
  eyeBack: "Atversti varžovo {name} kauliuką Nr. {nth}",
  eyeSeen: "{name} turi {tile}",
  eyeOpenedOther: "Atverstas žaidėjo {name} kauliukas",
  eyeOpenedYours: "Atverstas jūsų kauliukas {tile}",
  eyeUsed: "Šį raundą jau atvertėte kauliuką.",
  eyeChangedBid: "Su Akimi: deklaruoti {now} vietoj {before}",
  eyeChangedPlay: "Su Akimi: {now} vietoj {before}",
  eyeNotYourTurn: "Kauliuką galite atversti tik per savo ėjimą.",
  eyeGone: "Šio kauliuko nebegalima atversti."
} as const satisfies TeamNewsMessages;
