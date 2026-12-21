import { OG_IMAGE } from "../../site";

import type { ClassicPageMessages } from "./types";

/** The public Classic Domino rules page's own texts, Latvian; the keys are English's (`en.ts`). */
export const lv = {
  title: "Classic Domino noteikumi — kā spēlēt klasisko domino internetā",
  description:
    "Kā spēlēt Classic Domino, klasisko domino četriem: izdale, kas sāk, gājieni un izlaišana, aizsprostots raunds, punkti, atvērtās istabas un banka.",
  contents: "Saturs",
  play: "Spēlēt {game}",
  footer: "{game} ir daļa no {site}, bezmaksas atvērtā pirmkoda pārlūka spēles.",
  shareImageAlt: OG_IMAGE.alt.lv
} as const satisfies ClassicPageMessages;
