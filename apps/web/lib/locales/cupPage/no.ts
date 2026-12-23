import type { CupPageMessages } from "./types";

/** The public Weekly Cup page's own texts, Norwegian. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const no = {
  title: "{cup} — den ukentlige {site}-turneringen",
  description: "Den ukentlige {site}-turneringen: slik spilles utslagsturneringen i sanntid, påmelding og innsjekk, tidene og hvordan finalistene deler premiepotten.",
  lead: "{cup} er den ukentlige {site}-turneringen: en utslagsturnering i sanntid som er åpen for alle spillere med konto. Inngangsavgiften og premiene er gullmynter, spillets virtuelle valuta uten reell verdi.",
  contents: "Innhold",
  starts: "Starter hver uke",
  patrons: "Frem til start kan alle spillere med konto gi mynter: halvparten går til premiene, halvparten tas ut av spillet. Støttespillere bærer et merke til finalen er over og beholder et emblem og et trofé. Hvis turneringen blir avlyst, får alle tilbake hver eneste mynt.",
  play: "Åpne turneringen i spillet",
  footer: "{cup} er en del av {site}, et gratis nettleserspill med åpen kildekode.",
  shareImageAlt: "{cup}: turneringens oversikt med åpen påmelding, med nedtellingen til neste start, premiepotten og hvordan finalistene deler den, veien fra innledende omgang til finalen og Weekly Cup-emblemet."
} as const satisfies CupPageMessages;
