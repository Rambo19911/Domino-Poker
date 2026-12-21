import type { ClassicPageMessages } from "./types";

/** The public Classic Domino rules page's own texts, Estonian. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const et = {
  title: "Classic Domino reeglid — kuidas mängida klassikalist doominot veebis",
  description: "Kuidas mängida mängu Classic Domino, klassikalist doominot neljale: jagamine, kes alustab, käigud ja passimine, lukus voor, punktid, avatud toad ja pank.",
  lead: "Classic Domino: sobita kivi rea avatud otsaga, saa esimesena kõigist kividest lahti ja mängi enda valitud punktisummani, vahemikus {min} kuni {max}, botide või päris mängijate vastu.",
  contents: "Sisukord",
  play: "Mängi mängu {game}",
  footer: "{game} on osa mängust {site} — tasuta avatud lähtekoodiga brauserimängust.",
  shareImageAlt: "Classic Domino laud keset vooru: kivide rida keskel, mängija käsi all servas, punktitabel rea avatud otstega ja Classic Domino embleem.",
  tableImageAlt: "Classic Domino laud kolme boti vastu: kuus kivi reas laua keskel, mängija käsi all servas, käidavad kivid esile tõstetud, ja punktitabel, mis näitab rea avatud otsi.",
  tableImageCaption: "Laud: rida kasvab mõlemast otsast ja punktitabel näitab, milliseid numbreid saab järgmisena käia."
} as const satisfies ClassicPageMessages;
