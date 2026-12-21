import type { ClassicPageMessages } from "./types";

/** The public Classic Domino rules page's own texts, Italian. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const it = {
  title: "Regole di Classic Domino — come giocare al domino classico online",
  description: "Come giocare a Classic Domino, il domino classico per quattro: la distribuzione, chi comincia, turni e passi, il blocco, i punti, le stanze aperte e il piatto.",
  lead: "Classic Domino: accosta le tessere alle estremità aperte della fila, resta per primo senza tessere e gioca fino ai punti che scegli, da {min} a {max}, contro bot o giocatori reali.",
  contents: "Indice",
  play: "Gioca a {game}",
  footer: "{game} fa parte di {site}, un gioco per browser gratuito e open source.",
  shareImageAlt: "Un tavolo di Classic Domino a metà round: la fila di tessere al centro, la mano del giocatore in basso, il tabellone con le estremità aperte e l'emblema di Classic Domino.",
  tableImageAlt: "Un tavolo di Classic Domino contro tre bot: sei tessere in fila al centro, la mano del giocatore in basso con le tessere giocabili evidenziate e il tabellone che mostra le estremità aperte.",
  tableImageCaption: "Il tavolo: la fila cresce da entrambe le estremità e il tabellone mostra quali numeri si possono giocare dopo."
} as const satisfies ClassicPageMessages;
