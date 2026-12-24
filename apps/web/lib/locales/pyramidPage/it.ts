import type { PyramidPageMessages } from "./types";

export const it = {
  title: "Daily Pyramid: solitario di domino gratis, un rompicapo al giorno",
  description: "Solitario di domino gratis online da browser. Smonta la piramide di 28 tessere a coppie che fanno 12. Un nuovo rompicapo al giorno per tutti e pratica infinita.",
  lead: "Daily Pyramid è un rompicapo di domino in solitaria: {tiles} tessere a faccia in su in {rows} file, {pockets} tasche e una sola domanda. Quanti appoggi ti bastano?",
  contents: "Indice",
  play: "Gioca a {game}",
  footer: "{game} fa parte di {site}, un gioco per browser gratuito e open source.",
  shareImageAlt: "Una piramide di tessere di domino in sette file sul tavolo e l'emblema di Daily Pyramid.",
  tableImageAlt: "Una piramide di 28 tessere di domino in sette file, con la fila in basso libera, due tasche vuote sotto e i migliori risultati del giorno accanto.",
  tableImageCaption: "Il tavolo: le tessere libere sono chiare, quelle coperte sono scure e le due tasche ti aspettano sotto la piramide."
} as const satisfies PyramidPageMessages;
