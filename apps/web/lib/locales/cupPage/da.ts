import type { CupPageMessages } from "./types";

/** The public Weekly Cup page's own texts, Danish. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const da = {
  title: "{cup} — den ugentlige {site}-turnering",
  description: "Den ugentlige {site}-turnering: sådan spilles live knockoutturneringen, tilmelding og indtjekning, tiderne og hvordan finalisterne deler præmiepuljen.",
  lead: "{cup} er den ugentlige {site}-turnering: en live knockoutturnering, som er åben for alle spillere med en konto. Deltagergebyret og præmierne er guldmønter, spillets virtuelle valuta uden reel værdi.",
  contents: "Indhold",
  starts: "Starter hver uge",
  patrons: "Frem til start kan enhver spiller med en konto give mønter: halvdelen går til præmierne, og halvdelen udgår af spillet. Mæcener bærer et mærke, indtil finalen slutter, og beholder et emblem og et trofæ. Hvis turneringen aflyses, bliver hver mønt betalt tilbage.",
  play: "Åbn turneringen i spillet",
  footer: "{cup} er en del af {site}, et gratis browserspil med åben kildekode.",
  shareImageAlt: "{cup}: turneringens overblik med åben tilmelding, med nedtællingen til næste start, præmiepuljen og hvordan finalisterne deler den, vejen fra den indledende fase til finalen og Weekly Cup-emblemet."
} as const satisfies CupPageMessages;
