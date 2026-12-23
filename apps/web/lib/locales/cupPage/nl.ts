import type { CupPageMessages } from "./types";

/** The public Weekly Cup page's own texts, Dutch. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const nl = {
  title: "{cup} — het wekelijkse {site}-toernooi",
  description: "Het wekelijkse {site}-toernooi: hoe het live knock-outtoernooi verloopt, inschrijven en check-in, de tijden en hoe de finalisten de prijzenpot verdelen.",
  lead: "De {cup} is het wekelijkse {site}-toernooi: een live knock-outtoernooi dat openstaat voor elke speler met een account. De inleg en de prijzen zijn gouden munten, de virtuele munteenheid van het spel, zonder echte waarde.",
  contents: "Inhoud",
  starts: "Begint elke week",
  patrons: "Tot de start kan elke speler met een account munten bijdragen: de helft gaat naar de prijzen, de andere helft verdwijnt uit het spel. Sponsors dragen tot het einde van de finale een badge en behouden een embleem en een trofee. Als het toernooi wordt geannuleerd, komt elke munt terug.",
  play: "Het toernooi in het spel openen",
  footer: "De {cup} hoort bij {site}, een gratis opensource-browserspel.",
  shareImageAlt: "{cup}: het overzicht van het toernooi met open inschrijving, met het aftellen tot de volgende start, de prijzenpot en hoe de finalisten die verdelen, de weg van de voorronde naar de finale en het Weekly Cup-embleem."
} as const satisfies CupPageMessages;
