import type { LeaguePageMessages } from "./types";

export const cs = {
  title: "{league}: denní domino zdarma ve hře {site}",
  description: "Jak funguje týdenní liga hry {site}: jedna krátká hra denně, stejné kameny pro celou skupinu, deset kamenů jako úrovně a výhra v mincích.",
  lead: "V týdenní lize hry {site} odehrajete denně {rounds} kol proti botům. Všichni ve vaší skupině dostanou stejné kameny, takže lze výsledky porovnat.",
  account: "Pro hru v lize potřebujete bezplatný účet.",
  contents: "Obsah",
  coins: "Mince jsou jen herní měna. Nelze je koupit ani prodat a mimo hru nemají žádnou hodnotu.",
  play: "Otevřít ligu",
  footer: "{league} je součástí bezplatné prohlížečové hry {site} s otevřeným zdrojovým kódem.",
  shareImageAlt: "Deset černo-zlatých sloupců jako schody, na každém dominový kámen, jeden z nich je rozsvícený.",
  tableImageAlt: "Okno ligy: deset sloupců s kameny úrovní, body za týden a tabulka skupiny.",
  tableImageCaption: "Okno ligy: úrovně, váš týden a vaše skupina."
} as const satisfies LeaguePageMessages;
