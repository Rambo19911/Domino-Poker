import type { LeaguePageMessages } from "./types";

export const no = {
  title: "{league}: gratis daglig dominospill i {site}",
  description: "Slik fungerer ukesligaen i {site}: ett kort parti om dagen, samme brikker for hele gruppen, ti brikker som nivåer og premie i mynter.",
  lead: "I ukesligaen i {site} spiller du {rounds} runder om dagen mot boter. Alle i gruppen din får de samme brikkene, slik at resultatene kan sammenlignes.",
  account: "Du trenger en gratis konto for å spille i ligaen.",
  contents: "Innhold",
  coins: "Myntene er lekepenger. De kan ikke kjøpes eller selges og har ingen verdi utenfor spillet.",
  play: "Åpne ligaen",
  footer: "{league} er en del av {site}, et gratis nettleserspill med åpen kildekode.",
  shareImageAlt: "Ti søyler i svart og gull formet som en trapp, med en dominobrikke på hver, én av dem opplyst.",
  tableImageAlt: "Ligavinduet: ti søyler med brikkene for nivåene, ukens poeng og gruppetabellen.",
  tableImageCaption: "Ligavinduet: nivåene, uken din og gruppen din."
} as const satisfies LeaguePageMessages;
