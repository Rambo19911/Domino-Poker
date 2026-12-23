import type { CupPageMessages } from "./types";

/** The public Weekly Cup page's own texts, Italian. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const it = {
  title: "{cup} — il torneo settimanale di {site}",
  description: "Il torneo settimanale di {site}: come si gioca l'eliminazione diretta in tempo reale, iscrizione e check-in, i tempi e la divisione del montepremi.",
  lead: "La {cup} è il torneo settimanale di {site}: un torneo a eliminazione diretta in tempo reale, aperto a ogni giocatore con un account. La quota d'ingresso e i premi sono monete d'oro, la valuta virtuale del gioco, senza valore reale.",
  contents: "Indice",
  starts: "Inizia ogni settimana",
  patrons: "Fino all'inizio, qualsiasi giocatore con un account può donare monete: metà va al montepremi, metà esce dal gioco. I mecenati portano un distintivo fino al termine della finale e conservano un emblema e un trofeo. Se il torneo viene annullato, ogni moneta viene restituita.",
  play: "Apri il torneo nel gioco",
  footer: "La {cup} fa parte di {site}, un gioco per browser gratuito e open source.",
  shareImageAlt: "{cup}: la panoramica del torneo con le iscrizioni aperte, con il conto alla rovescia fino al prossimo inizio, il montepremi e la sua divisione tra i finalisti, il percorso dalle qualificazioni alla finale e l'emblema Weekly Cup."
} as const satisfies CupPageMessages;
