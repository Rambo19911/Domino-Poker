import type { TeamNewsMessages } from "./types";

export const be = {
  crestWaiting: {
    one: "{team}: {count} запыт",
    few: "{team}: {count} запыты",
    many: "{team}: {count} запытаў",
    other: "{team}: {count} запытаў"
  },
  crestNew: "{team}: нешта новае",
  newInTeams: {
    one: "{count} новае ў Teams",
    few: "{count} новыя ў Teams",
    many: "{count} новых у Teams",
    other: "{count} новых у Teams"
  },
  newLetters: {
    one: "{count} новы ліст",
    few: "{count} новыя лісты",
    many: "{count} новых лістоў",
    other: "{count} новых лістоў"
  },
  newOfAll: {
    one: "{count} новае",
    few: "{count} новыя",
    many: "{count} новых",
    other: "{count} новых"
  },
  wrote: "{name} піша ў Teams",
  sentLetter: "{name} дасылае вам ліст",
  asksFor: "{name} просіць {coins}",
  wantsToJoin: "{name} хоча далучыцца",
  received: "Вы атрымалі {coins}",
  declined: "Ваш запыт адхілены",
  expired: "Тэрмін запыту выйшаў",
  notAccepted: "Каманда {team} вас не прыняла",
  reasonGiven: "Прычына: {reason}",
  youAreIn: "Цяпер вы ў камандзе {team}",
  youWereRemoved: "Вас выдалілі з каманды {team}",
  youAreLeader: "Цяпер вы капітан",
  joined: "{name} далучаецца да каманды",
  left: "{name} пакідае каманду",
  removed: "Гульца {name} выдалілі з каманды",
  newLeader: "{name} цяпер капітан",
  deposited: "{name} уносіць {coins} у касу",
  gave: "{by} выдае {coins} гульцу {name}",
  invested: "{name} укладае {coins} у крышталь",
  eventLevel: "Крышталь дасягнуў узроўню {level}",
  nextPays: "Узровень {next} прыносіць у касу да {coins} за дзень",
  levelPays: "Узровень {level}: да {now} за дзень, было {before}",
  disbanding: {
    one: "{team} закрыецца праз {count} дзень",
    few: "{team} закрыецца праз {count} дні",
    many: "{team} закрыецца праз {count} дзён",
    other: "{team} закрыецца праз {count} дзён"
  },
  disbandingOff: "Каманда {team} застаецца",
  noticesSwitch: "Апавяшчэнні пра каманды і лісты",
  noticesSwitchFirst: "Апавяшчэнні пра каманды",
  eyeButton: "Адкрыць костку",
  eyePick: "Абярыце костку іншага гульца",
  eyeBack: "Адкрыць костку {nth} гульца {name}",
  eyeSeen: "{name} мае {tile}",
  eyeOpenedOther: "Костку гульца {name} адкрылі",
  eyeOpenedYours: "Вашу костку {tile} адкрылі",
  eyeUsed: "Вы ўжо адкрылі костку ў гэтым раўндзе.",
  eyeChangedBid: "З Вокам: заяўка {now} замест {before}",
  eyeChangedPlay: "З Вокам: {now} замест {before}",
  eyeNotYourTurn: "Адкрыць костку можна толькі ў свой ход.",
  eyeGone: "Гэтую костку ўжо нельга адкрыць."
} as const satisfies TeamNewsMessages;
