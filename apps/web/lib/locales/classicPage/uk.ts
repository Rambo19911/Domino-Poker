import type { ClassicPageMessages } from "./types";

/** The public Classic Domino rules page's own texts, Ukrainian. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const uk = {
  title: "Правила Classic Domino — як грати в класичне доміно онлайн",
  description: "Як грати в Classic Domino, класичне доміно на чотирьох: роздача, хто починає, ходи й пас, заблокований раунд, очки, відкриті кімнати та банк.",
  contents: "Зміст",
  play: "Грати в {game}",
  footer: "{game} — частина {site}, безкоштовної браузерної гри з відкритим кодом.",
  shareImageAlt: "Стіл Domino Poker посеред раунду: чотири руки з кістками доміно навколо зеленого столу, взятка в центрі, таблиця результатів раунду та емблема Domino Poker."
} as const satisfies ClassicPageMessages;
