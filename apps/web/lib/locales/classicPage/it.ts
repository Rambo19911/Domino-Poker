import type { ClassicPageMessages } from "./types";

/** The public Classic Domino rules page's own texts, Italian. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const it = {
  title: "Regole di Classic Domino — come giocare al domino classico online",
  description: "Come giocare a Classic Domino, il domino classico per quattro: la distribuzione, chi comincia, turni e passi, il blocco, i punti, le stanze aperte e il piatto.",
  lead: "Classic Domino: accosta le tessere alle estremità aperte della fila, resta per primo senza tessere e gioca fino ai punti che scegli, da {min} a {max}, contro bot o giocatori reali.",
  contents: "Indice",
  play: "Gioca a {game}",
  footer: "{game} fa parte di {site}, un gioco per browser gratuito e open source.",
  shareImageAlt: "Il tavolo di Domino Poker a metà mano: quattro mani di domino attorno a un tavolo verde, la presa al centro, il tabellone della mano e l'emblema di Domino Poker."
} as const satisfies ClassicPageMessages;
