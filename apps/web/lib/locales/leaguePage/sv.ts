import type { LeaguePageMessages } from "./types";

export const sv = {
  title: "{league}: gratis dagligt dominospel i {site}",
  description: "Så fungerar veckoligan i {site}: ett kort parti om dagen, samma brickor för hela gruppen, tio brickor som nivåer och vinst i mynt.",
  lead: "I {site}s veckoliga spelar du {rounds} ronder om dagen mot bottar. Alla i din grupp får samma brickor, så att resultaten kan jämföras.",
  account: "Du behöver ett gratis konto för att spela i ligan.",
  contents: "Innehåll",
  coins: "Mynten är låtsaspengar. De kan inte köpas eller säljas och har inget värde utanför spelet.",
  play: "Öppna ligan",
  footer: "{league} är en del av {site}, ett gratis webbläsarspel med öppen källkod.",
  shareImageAlt: "Tio staplar i svart och guld som en trappa, med en dominobricka på varje, varav en är upplyst.",
  tableImageAlt: "Ligafönstret: tio staplar med nivåernas brickor, veckans poäng och gruppens tabell.",
  tableImageCaption: "Ligafönstret: nivåerna, din vecka och din grupp."
} as const satisfies LeaguePageMessages;
