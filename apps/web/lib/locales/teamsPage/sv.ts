import type { TeamsPageMessages } from "./types";

export const sv = {
  title: "Teams i {site}: en kassa, en kristall, gemensamma bonusar",
  titleFirst: "Teams i {site}: tio spelare, en kassa, en vapensköld",
  description: "Så fungerar lag i {site}, ett gratis dominospel online i webbläsaren: att skapa lag, den gemensamma kassan, kristallen som växer och dess bonusar.",
  descriptionFirst: "Så fungerar lag i {site}, ett gratis dominospel online i webbläsaren: att skapa lag, vapenskölden, den gemensamma kassan och lagchatten.",
  lead: "I {site} kan upp till {members} spelare bilda ett lag. De delar en kassa med mynt och en kristall som växer och låser upp bonusar för dem alla.",
  leadFirst: "I {site} kan upp till {members} spelare bilda ett lag med en vapensköld, en gemensam kassa med mynt och en egen chatt.",
  leadCrystal: "I {site} kan upp till {members} spelare bilda ett lag. De delar en kassa med mynt och en kristall som växer och betalar ut mynt till kassan.",
  contents: "Innehåll",
  coins: "Mynten är låtsaspengar. De kan inte köpas eller säljas och har inget värde utanför spelet.",
  play: "Öppna Teams",
  footer: "Teams är en del av {site}, ett gratis webbläsarspel med öppen källkod.",
  crestImageAlt: "Tio dominobrickor i en halvcirkel runt ett lags vapensköld: en gyllene uggla på en grön sköld.",
  bankImageAlt: "Ett öppet kassaskåp fullt av guldmynt, med fler mynt utspridda på ett bord av svart marmor.",
  shareImageAlt: "En stor kristall på en marmorsockel med lagets vapensköld, omgiven av små bilder på dess bonusar.",
  shareImageAltFirst: "Ett lags vapensköld: en gyllene uggla på en sköld, på en sockel av svart marmor mellan gröna pelare.",
  shareImageAltCrystal: "En stor kristall på en marmorsockel med lagets vapensköld.",
  tableImageAlt: "Teams-skärmen: kassan, förfrågningar och medlemmar till vänster, kristallen i mitten och lagchatten till höger.",
  tableImageAltFirst: "Teams-skärmen: kassan, förfrågningar och medlemmar till vänster, lagets vapensköld i mitten och lagchatten till höger.",
  tableImageCaption: "Teams-skärmen: kassa och medlemmar, kristallen och chatten.",
  tableImageCaptionFirst: "Teams-skärmen: kassa och medlemmar, vapenskölden och chatten."
} as const satisfies TeamsPageMessages;
