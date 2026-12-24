import type { FivesPageMessages } from "./types";

export const it = {
  title: "Regole del domino All Fives — Come giocare online",
  description: "Come giocare al domino All Fives online: estremità libere, perno, punti per i multipli di cinque, finire le tessere, blocco e fine della partita.",
  lead: "All Fives: collega le tessere alle estremità libere, fai punti ogni volta che la somma è un multiplo di cinque e gioca fino al punteggio che scegli, da {min} a {max}, contro i bot o giocatori reali.",
  contents: "Indice",
  play: "Gioca a {game}",
  footer: "{game} fa parte di {site}, un gioco per browser gratuito e open source.",
  shareImageAlt: "Un tavolo di All Fives a metà mano: tessere disposte a croce con un numero a ogni estremità libera, la mano del giocatore in basso e l'emblema di All Fives.",
  tableImageAlt: "Un tavolo di All Fives contro tre bot: tessere disposte in quattro direzioni a partire dal perno, un numero a ogni estremità libera, la loro somma sopra la mano e i punti di tutti e quattro i giocatori a destra.",
  tableImageCaption: "Il tavolo: il numero a ogni estremità indica quanto vale ora, e la somma decide se la prossima tessera fa punti."
} as const satisfies FivesPageMessages;
