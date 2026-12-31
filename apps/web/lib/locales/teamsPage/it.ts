import type { TeamsPageMessages } from "./types";

export const it = {
  title: "Teams su {site}: una cassa, un cristallo, bonus condivisi",
  description: "Come funzionano le squadre su {site}, browser game di domino online gratis: creare una squadra, la cassa comune, il cristallo che cresce e i suoi bonus.",
  lead: "Su {site} fino a {members} giocatori possono formare una squadra. Condividono una cassa di monete e un cristallo che cresce e sblocca bonus per tutti.",
  contents: "Indice",
  coins: "Le monete sono valuta di gioco. Non si possono comprare né vendere e non hanno valore fuori dal gioco.",
  play: "Apri Teams",
  footer: "Teams fa parte di {site}, un browser game gratuito e open source.",
  crestImageAlt: "Dieci tessere del domino a semicerchio attorno allo stemma di una squadra: un gufo dorato su uno scudo verde.",
  bankImageAlt: "Una cassaforte aperta piena di monete d'oro, con altre sparse su un tavolo di marmo nero.",
  crystalImageAlt: "Un grande cristallo viola con una corona dorata, circondato da cristalli blu e verdi più piccoli, su un piedistallo di marmo nero.",
  bonusesImageAlt: "Una tessera del domino su un tavolo rotondo di marmo nero: cristalli viola, blu e verdi le esplodono attorno.",
  rankImageAlt: "Un podio di marmo nero con gli stemmi di tre squadre: un gufo dorato sul gradino più alto sotto un arco di dieci tessere del domino, un leone a sinistra e un drago a destra.",
  shareImageAlt: "Un grande cristallo viola con una corona dorata su un piedistallo di marmo nero, circondato da piccole immagini dei suoi dieci bonus.",
  tableImageAlt: "La schermata di Teams: cassa, richieste e membri a sinistra, il cristallo con i suoi dieci bonus al centro e la chat della squadra a destra.",
  tableImageCaption: "La schermata di Teams: cassa e membri, il cristallo e la chat."
} as const satisfies TeamsPageMessages;
