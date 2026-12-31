import type { LeaguePageMessages } from "./types";

export const it = {
  title: "{league}: domino gratis ogni giorno su {site}",
  description: "Come funziona la lega settimanale di {site}: una breve partita al giorno, stesse tessere per il gruppo, dieci tessere come livelli e premio in monete.",
  lead: "Nella lega settimanale di {site} giochi {rounds} mani al giorno contro i bot. Tutti nel tuo gruppo ricevono le stesse tessere, così si possono confrontare i risultati.",
  account: "Per giocare nella lega serve un account gratuito.",
  contents: "Indice",
  coins: "Le monete sono valuta di gioco. Non si possono comprare né vendere e non hanno valore fuori dal gioco.",
  play: "Apri la lega",
  footer: "La {league} fa parte di {site}, un browser game gratuito e open source.",
  shareImageAlt: "Dieci colonne nere e oro a gradini, con una tessera del domino su ciascuna; una è illuminata.",
  tableImageAlt: "La finestra della lega: dieci colonne con le tessere dei livelli, i punti della settimana e la tabella del gruppo.",
  tableImageCaption: "La finestra della lega: i livelli, la tua settimana e il tuo gruppo."
} as const satisfies LeaguePageMessages;
