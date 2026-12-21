import type { ClassicPageMessages } from "./types";

/** The public Classic Domino rules page's own texts, Norwegian. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const no = {
  title: "Regler for Classic Domino — slik spiller du klassisk domino på nett",
  description: "Slik spiller du Classic Domino, klassisk domino for fire: utdelingen, hvem som begynner, trekk og å stå over, blokkert runde, poeng, åpne rom og potten.",
  lead: "Classic Domino: legg brikker inntil radens åpne ender, bli først kvitt alle brikkene dine og spill til den poengsummen du velger, fra {min} til {max}, mot boter eller ekte spillere.",
  contents: "Innhold",
  play: "Spill {game}",
  footer: "{game} er en del av {site}, et gratis nettleserspill med åpen kildekode.",
  shareImageAlt: "Et bord i Classic Domino midt i en runde: raden av brikker i midten, spillerens hånd nederst, poengtavlen med de åpne endene og emblemet til Classic Domino.",
  tableImageAlt: "Et bord i Classic Domino mot tre boter: seks brikker på rad i midten, spillerens hånd nederst med de spillbare brikkene uthevet, og poengtavlen som viser de åpne endene.",
  tableImageCaption: "Bordet: raden vokser i begge ender, og poengtavlen viser hvilke tall som kan spilles neste gang."
} as const satisfies ClassicPageMessages;
