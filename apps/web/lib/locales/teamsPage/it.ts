import type { TeamsPageMessages } from "./types";

export const it = {
  title: "Teams su {site}: una cassa, un cristallo, bonus condivisi",
  titleFirst: "Teams su {site}: dieci giocatori, una cassa, uno stemma",
  description: "Come funzionano le squadre su {site}, browser game di domino online gratis: creare una squadra, la cassa comune, il cristallo che cresce e i suoi bonus.",
  descriptionFirst: "Come funzionano le squadre su {site}, browser game di domino online gratis: creare una squadra, lo stemma, la cassa comune e la chat di squadra.",
  lead: "Su {site} fino a {members} giocatori possono formare una squadra. Condividono una cassa di monete e un cristallo che cresce e sblocca bonus per tutti.",
  leadFirst: "Su {site} fino a {members} giocatori possono formare una squadra con uno stemma, una cassa di monete condivisa e una chat tutta loro.",
  leadCrystal: "Su {site} fino a {members} giocatori possono formare una squadra. Condividono una cassa di monete e un cristallo che cresce e versa monete nella cassa.",
  contents: "Indice",
  coins: "Le monete sono valuta di gioco. Non si possono comprare né vendere e non hanno valore fuori dal gioco.",
  play: "Apri Teams",
  footer: "Teams fa parte di {site}, un browser game gratuito e open source.",
  crestImageAlt: "Dieci tessere del domino a semicerchio attorno allo stemma di una squadra: un gufo dorato su uno scudo verde.",
  bankImageAlt: "Una cassaforte aperta piena di monete d'oro, con altre sparse su un tavolo di marmo nero.",
  shareImageAlt: "Un grande cristallo su un piedistallo di marmo con lo stemma della squadra, circondato da piccole immagini dei suoi bonus.",
  shareImageAltFirst: "Lo stemma di una squadra: un gufo dorato su uno scudo, poggiato su un piedistallo di marmo nero tra colonne verdi.",
  shareImageAltCrystal: "Un grande cristallo su un piedistallo di marmo con lo stemma della squadra.",
  tableImageAlt: "La schermata di Teams: la cassa, le richieste e i membri a sinistra, il cristallo al centro e la chat di squadra a destra.",
  tableImageAltFirst: "La schermata di Teams: la cassa, le richieste e i membri a sinistra, lo stemma della squadra al centro e la chat di squadra a destra.",
  tableImageCaption: "La schermata di Teams: cassa e membri, il cristallo e la chat.",
  tableImageCaptionFirst: "La schermata di Teams: cassa e membri, lo stemma e la chat."
} as const satisfies TeamsPageMessages;
