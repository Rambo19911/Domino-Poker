import type { ClassicPageMessages } from "./types";

/** The public Classic Domino rules page's own texts, Slovak. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const sk = {
  title: "Pravidlá Classic Domino — ako hrať klasické domino online",
  description: "Ako hrať Classic Domino, klasické domino pre štyroch hráčov: rozdanie, kto začína, ťahy a pasovanie, zablokované kolo, body, otvorené miestnosti a bank.",
  lead: "Classic Domino: prikladajte kamene k voľným koncom radu, zbavte sa ako prví všetkých kameňov a hrajte do zvoleného počtu bodov, od {min} do {max}, proti počítačom alebo skutočným hráčom.",
  contents: "Obsah",
  play: "Hrať {game}",
  footer: "{game} je súčasťou {site}, bezplatnej prehliadačovej hry s otvoreným zdrojovým kódom.",
  shareImageAlt: "Stôl hry Classic Domino uprostred kola: rad kameňov v strede, ruka hráča pri spodnom okraji, tabuľka bodov s voľnými koncami a emblém Classic Domino.",
  tableImageAlt: "Stôl hry Classic Domino proti trom počítačom: šesť kameňov v rade v strede, ruka hráča pri spodnom okraji so zvýraznenými hrateľnými kameňmi a tabuľka bodov, ktorá ukazuje voľné konce.",
  tableImageCaption: "Stôl: rad rastie z oboch koncov a tabuľka bodov ukazuje, ktoré čísla možno zahrať ďalej."
} as const satisfies ClassicPageMessages;
