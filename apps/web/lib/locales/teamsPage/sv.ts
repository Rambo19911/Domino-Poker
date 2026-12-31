import type { TeamsPageMessages } from "./types";

export const sv = {
  title: "Teams i {site}: en kassa, en kristall, gemensamma bonusar",
  description: "Så fungerar lag i {site}, ett gratis dominospel online i webbläsaren: att skapa lag, den gemensamma kassan, kristallen som växer och dess bonusar.",
  lead: "I {site} kan upp till {members} spelare bilda ett lag. De delar en kassa med mynt och en kristall som växer och låser upp bonusar för dem alla.",
  contents: "Innehåll",
  coins: "Mynten är låtsaspengar. De kan inte köpas eller säljas och har inget värde utanför spelet.",
  play: "Öppna Teams",
  footer: "Teams är en del av {site}, ett gratis webbläsarspel med öppen källkod.",
  crestImageAlt: "Tio dominobrickor i en halvcirkel runt ett lags vapensköld: en gyllene uggla på en grön sköld.",
  bankImageAlt: "Ett öppet kassaskåp fullt av guldmynt, med fler mynt utspridda på ett bord av svart marmor.",
  crystalImageAlt: "En stor violett kristall med en gyllene krona och mindre blå och gröna kristaller runt omkring, på en sockel av svart marmor.",
  bonusesImageAlt: "En dominobricka på ett runt bord av svart marmor: violetta, blå och gröna kristaller skjuter ut runt den.",
  rankImageAlt: "Ett podium av svart marmor med tre lags vapensköldar: en gyllene uggla på det högsta steget under en båge av tio dominobrickor, ett lejon till vänster och en drake till höger.",
  shareImageAlt: "En stor violett kristall med en gyllene krona på en sockel av svart marmor, och runt den små bilder av dess tio bonusar.",
  tableImageAlt: "Teams-skärmen: kassan, förfrågningar och medlemmar till vänster, kristallen med sina tio bonusar i mitten och lagchatten till höger.",
  tableImageCaption: "Teams-skärmen: kassa och medlemmar, kristallen och chatten."
} as const satisfies TeamsPageMessages;
