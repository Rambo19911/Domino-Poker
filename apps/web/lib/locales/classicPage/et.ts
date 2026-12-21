import type { ClassicPageMessages } from "./types";

/** The public Classic Domino rules page's own texts, Estonian. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const et = {
  title: "Classic Domino reeglid — kuidas mängida klassikalist doominot veebis",
  description: "Kuidas mängida mängu Classic Domino, klassikalist doominot neljale: jagamine, kes alustab, käigud ja passimine, lukus voor, punktid, avatud toad ja pank.",
  lead: "Classic Domino: sobita kivi rea avatud otsaga, saa esimesena kõigist kividest lahti ja mängi enda valitud punktisummani, vahemikus {min} kuni {max}, botide või päris mängijate vastu.",
  contents: "Sisukord",
  play: "Mängi mängu {game}",
  footer: "{game} on osa mängust {site} — tasuta avatud lähtekoodiga brauserimängust.",
  shareImageAlt: "Mängu Domino Poker laud keset ringi: neli doominokätt rohelise laua ümber, tihi keskel, ringi tulemustabel ja mängu Domino Poker embleem."
} as const satisfies ClassicPageMessages;
