import type { FivesPageMessages } from "./types";

export const da = {
  title: "All Fives-dominoregler — Sådan spiller du online",
  description: "Sådan spiller du All Fives online: åbne ender, krydsbrikken, point for summer delelige med fem, at blive færdig, blokerede runder og spillets afslutning.",
  lead: "All Fives: match de åbne ender, få point, hver gang summen er delelig med fem, og spil til et valgfrit pointmål fra {min} til {max} mod bots eller rigtige spillere.",
  contents: "Indhold",
  play: "Spil {game}",
  footer: "{game} er en del af {site}, et gratis open source-browserspil.",
  shareImageAlt: "Et All Fives-bord midt i en runde: brikker lagt i et kryds med et tal ved hver åben ende, spillerens hånd langs bunden og All Fives-emblemet.",
  tableImageAlt: "Et All Fives-bord mod tre bots: brikker lagt ud fra krydsbrikken i fire retninger, et tal ved hver åben ende, deres sum over hånden og alle fire spilleres point til højre.",
  tableImageCaption: "Bordet: tallet ved hver ende viser, hvor meget den tæller nu, og summen afgør, om den næste brik giver point."
} as const satisfies FivesPageMessages;
