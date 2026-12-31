import type { LeaguePageMessages } from "./types";

export const da = {
  title: "{league}: et gratis dagligt dominospil i {site}",
  description: "Sådan fungerer den ugentlige liga i {site}: ét kort spil om dagen, de samme brikker til hele gruppen, ti brikker som niveauer og en præmie i mønter.",
  lead: "I den ugentlige liga i {site} spiller du {rounds} runder om dagen mod bots. Alle i din gruppe får de samme brikker, så resultaterne kan sammenlignes.",
  account: "Du skal have en gratis konto for at spille i ligaen.",
  contents: "Indhold",
  coins: "Mønterne er legepenge. De kan ikke købes eller sælges og har ingen værdi uden for spillet.",
  play: "Åbn ligaen",
  footer: "{league} er en del af {site}, et gratis browserspil med åben kildekode.",
  shareImageAlt: "Ti søjler i sort og guld som en trappe med en dominobrik på hver. Én af dem er oplyst.",
  tableImageAlt: "Ligavinduet: ti søjler med niveauernes brikker, ugens point og gruppetabellen.",
  tableImageCaption: "Ligavinduet: niveauerne, din uge og din gruppe."
} as const satisfies LeaguePageMessages;
