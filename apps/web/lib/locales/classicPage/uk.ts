import type { ClassicPageMessages } from "./types";

/** The public Classic Domino rules page's own texts, Ukrainian. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const uk = {
  title: "Правила Classic Domino — як грати в класичне доміно онлайн",
  description: "Як грати в Classic Domino, класичне доміно на чотирьох: роздача, хто починає, ходи й пас, заблокований раунд, очки, відкриті кімнати та банк.",
  lead: "Classic Domino: приставляйте кістки до вільних кінців ряду, першими позбудьтеся всіх кісток і грайте до обраної кількості очок, від {min} до {max}, проти ботів або справжніх гравців.",
  contents: "Зміст",
  play: "Грати в {game}",
  footer: "{game} — частина {site}, безкоштовної браузерної гри з відкритим кодом.",
  shareImageAlt: "Стіл Classic Domino посеред раунду: ряд кісток у центрі, рука гравця внизу, таблиця очок із вільними кінцями та емблема Classic Domino.",
  tableImageAlt: "Стіл Classic Domino проти трьох ботів: шість кісток у ряд у центрі, рука гравця внизу з підсвіченими кістками, якими можна ходити, і таблиця очок, що показує вільні кінці.",
  tableImageCaption: "Стіл: ряд росте з обох кінців, а таблиця очок показує, які числа можна поставити далі."
} as const satisfies ClassicPageMessages;
