import type { TeamNewsMessages } from "./types";

export const uk = {
  crestWaiting: {
    one: "{team}: {count} запит",
    few: "{team}: {count} запити",
    many: "{team}: {count} запитів",
    other: "{team}: {count} запитів"
  },
  crestNew: "{team}: щось нове",
  newInTeams: {
    one: "{count} нове в Teams",
    few: "{count} нові в Teams",
    many: "{count} нових у Teams",
    other: "{count} нових у Teams"
  },
  newLetters: {
    one: "{count} нове повідомлення",
    few: "{count} нові повідомлення",
    many: "{count} нових повідомлень",
    other: "{count} нових повідомлень"
  },
  newOfAll: {
    one: "{count} нове",
    few: "{count} нові",
    many: "{count} нових",
    other: "{count} нових"
  },
  wrote: "{name} пише в Teams",
  sentLetter: "{name} надсилає вам повідомлення",
  asksFor: "{name} просить {coins}",
  wantsToJoin: "{name} хоче приєднатися",
  received: "Ви отримали {coins}",
  declined: "Ваш запит відхилено",
  expired: "Ваш запит застарів",
  notAccepted: "Команда «{team}» вас не прийняла",
  reasonGiven: "Причина: {reason}",
  youAreIn: "Тепер ви в команді «{team}»",
  youWereRemoved: "Вас видалили з команди «{team}»",
  youAreLeader: "Тепер ви капітан",
  joined: "{name} приєднується до команди",
  left: "{name} виходить із команди",
  removed: "З команди видалено гравця {name}",
  newLeader: "{name} тепер капітан",
  deposited: "{name} кладе {coins} у скарбницю",
  gave: "{by} видає {coins} гравцю {name}",
  invested: "{name} вкладає {coins} у кристал",
  eventLevel: "Кристал досяг рівня {level}",
  nextPays: "Рівень {next} приносить у скарбницю до {coins} на день",
  levelPays: "Рівень {level}: до {now} на день, було {before}",
  disbanding: {
    one: "{team}: закриття через {count} день",
    few: "{team}: закриття через {count} дні",
    many: "{team}: закриття через {count} днів",
    other: "{team}: закриття через {count} днів"
  },
  disbandingOff: "Команда «{team}» залишається",
  noticesSwitch: "Сповіщення про команди й повідомлення",
  noticesSwitchFirst: "Сповіщення про команди",
  eyeButton: "Відкрити кістку",
  eyePick: "Оберіть кістку іншого гравця",
  eyeBack: "Відкрити кістку {nth} гравця {name}",
  eyeSeen: "{name} має {tile}",
  eyeOpenedOther: "Відкрито кістку гравця {name}",
  eyeOpenedYours: "Вашу кістку {tile} відкрито",
  eyeUsed: "Цього раунду ви вже відкрили кістку.",
  eyeChangedBid: "З Оком: заявка {now} замість {before}",
  eyeChangedPlay: "З Оком: {now} замість {before}",
  eyeNotYourTurn: "Відкрити кістку можна лише у свій хід.",
  eyeGone: "Цю кістку вже не можна відкрити."
} as const satisfies TeamNewsMessages;
