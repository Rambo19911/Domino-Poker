import type { CupPageMessages } from "./types";

/** The public Weekly Cup page's own texts, Swedish. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const sv = {
  title: "{cup} — den veckovisa {site}-turneringen",
  description: "Den veckovisa {site}-turneringen: så går utslagsturneringen i realtid till, anmälan och incheckning, tiderna och hur finalisterna delar vinstpotten.",
  lead: "{cup} är den veckovisa {site}-turneringen: en utslagsturnering i realtid som är öppen för alla spelare med konto. Insatsen och priserna är guldmynt, spelets virtuella valuta utan verkligt värde.",
  contents: "Innehåll",
  starts: "Startar varje vecka",
  patrons: "Fram till start kan alla spelare med ett konto skänka mynt: hälften går till priserna, hälften försvinner ur spelet. Sponsorer bär ett märke tills finalen är slut och får behålla ett emblem och en trofé. Om turneringen ställs in kommer varje mynt tillbaka.",
  play: "Öppna turneringen i spelet",
  footer: "{cup} är en del av {site}, ett gratis webbläsarspel med öppen källkod.",
  shareImageAlt: "{cup}: turneringens översikt med öppen anmälan, med nedräkningen till nästa start, vinstpotten och hur finalisterna delar den, vägen från försöksomgången till finalen och Weekly Cup-emblemet."
} as const satisfies CupPageMessages;
