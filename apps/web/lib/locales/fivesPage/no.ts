import type { FivesPageMessages } from "./types";

export const no = {
  title: "All Fives-regler – slik spiller du domino på nett",
  description: "Slik spiller du All Fives på nett: åpne ender, kryssbrikken, poeng når summen er delelig med fem, å bli ferdig, blokkerte runder og slutten på partiet.",
  lead: "All Fives: legg brikker i de åpne endene, få poeng hver gang summen er delelig med fem, og spill til poengmålet du velger, fra {min} til {max}, mot boter eller ekte spillere.",
  contents: "Innhold",
  play: "Spill {game}",
  footer: "{game} er en del av {site}, et gratis nettleserspill med åpen kildekode.",
  shareImageAlt: "Et All Fives-bord midt i en runde: brikker lagt i kors med et tall ved hver åpen ende, spillerens hånd nederst og All Fives-emblemet.",
  tableImageAlt: "Et All Fives-bord mot tre boter: brikker lagt ut fra kryssbrikken i fire retninger, et tall ved hver åpen ende, summen av dem over hånden og poengene til alle fire spillerne til høyre.",
  tableImageCaption: "Bordet: tallet ved hver ende viser hvor mye den teller nå, og summen avgjør om neste brikke gir poeng."
} as const satisfies FivesPageMessages;
