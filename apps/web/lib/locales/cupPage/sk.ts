import type { CupPageMessages } from "./types";

/** The public Weekly Cup page's own texts, Slovak. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const sk = {
  title: "{cup} — týždenný turnaj {site}",
  description: "Týždenný turnaj {site}: ako prebieha živý vyraďovací turnaj, registrácia a potvrdenie účasti, časomiera a ako si finalisti rozdelia výherný bank.",
  lead: "{cup} je týždenný turnaj {site}: živý vyraďovací turnaj, na ktorom sa môže zúčastniť každý hráč s účtom. Štartovné aj výhry sú zlaté mince, virtuálna mena hry bez skutočnej hodnoty.",
  contents: "Obsah",
  starts: "Začína každý týždeň",
  patrons: "Do začiatku môže každý hráč s účtom prispieť mincami: polovica ide na výhry, polovica z hry zmizne. Patróni nosia odznak až do konca finále a zostane im emblém a trofej. Ak sa turnaj zruší, vráti sa každá minca.",
  play: "Otvoriť turnaj v hre",
  footer: "{cup} je súčasťou {site}, bezplatnej prehliadačovej hry s otvoreným zdrojovým kódom.",
  shareImageAlt: "{cup}: prehľad turnaja s otvorenou registráciou, na ktorom je odpočet do ďalšieho štartu, výherný bank a jeho rozdelenie medzi finalistov, cesta z predkola do finále a emblém Weekly Cup."
} as const satisfies CupPageMessages;
