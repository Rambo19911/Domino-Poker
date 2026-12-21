import type { CupPageMessages } from "./types";

/** The public Weekly Cup page's own texts, Ukrainian. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const uk = {
  title: "{cup} — щотижневий турнір {site}",
  description: "Щотижневий турнір {site}: як проходить турнір на вибування наживо, реєстрація та підтвердження участі, контроль часу й розподіл призового фонду.",
  lead: "{cup} — це щотижневий турнір {site}: турнір на вибування наживо, у якому може взяти участь кожен гравець з обліковим записом. Вступний внесок і призи — це золоті монети, віртуальна валюта гри без реальної вартості.",
  contents: "Зміст",
  starts: "Початок щотижня",
  play: "Відкрити турнір у грі",
  footer: "{cup} — частина {site}, безкоштовної браузерної гри з відкритим кодом.",
  shareImageAlt: "{cup}: огляд турніру з відкритою реєстрацією, на якому видно відлік до наступного старту, призовий фонд і його розподіл між фіналістами, шлях від відбору до фіналу та емблему Weekly Cup."
} as const satisfies CupPageMessages;
