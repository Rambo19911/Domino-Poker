import type { ClassicPageMessages } from "./types";

/** The public Classic Domino rules page's own texts, Czech. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const cs = {
  title: "Pravidla Classic Domino — jak hrát klasické domino online",
  description: "Jak hrát Classic Domino, klasické domino pro čtyři hráče: rozdání, kdo začíná, tahy a pasování, zablokované kolo, body, otevřené místnosti a bank.",
  lead: "Classic Domino: přikládejte kameny k volným koncům řady, zbavte se jako první všech kamenů a hrajte do zvoleného počtu bodů, od {min} do {max}, proti botům nebo skutečným hráčům.",
  contents: "Obsah",
  play: "Hrát {game}",
  footer: "{game} je součástí {site}, bezplatné prohlížečové hry s otevřeným zdrojovým kódem.",
  shareImageAlt: "Stůl Domino Poker uprostřed kola: čtyři ruce s dominovými kameny kolem zeleného stolu, zdvih uprostřed, tabulka výsledků kola a emblém Domino Poker."
} as const satisfies ClassicPageMessages;
