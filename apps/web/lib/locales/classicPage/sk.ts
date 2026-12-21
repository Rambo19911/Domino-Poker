import type { ClassicPageMessages } from "./types";

/** The public Classic Domino rules page's own texts, Slovak. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const sk = {
  title: "Pravidlá Classic Domino — ako hrať klasické domino online",
  description: "Ako hrať Classic Domino, klasické domino pre štyroch hráčov: rozdanie, kto začína, ťahy a pasovanie, zablokované kolo, body, otvorené miestnosti a bank.",
  lead: "Classic Domino: prikladajte kamene k voľným koncom radu, zbavte sa ako prví všetkých kameňov a hrajte do zvoleného počtu bodov, od {min} do {max}, proti počítačom alebo skutočným hráčom.",
  contents: "Obsah",
  play: "Hrať {game}",
  footer: "{game} je súčasťou {site}, bezplatnej prehliadačovej hry s otvoreným zdrojovým kódom.",
  shareImageAlt: "Stôl Domino Poker uprostred kola: štyri ruky s dominovými kameňmi okolo zeleného stola, zdvih v strede, tabuľka výsledkov kola a emblém Domino Poker."
} as const satisfies ClassicPageMessages;
