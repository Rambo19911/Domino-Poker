import type { FivesPageMessages } from "./types";

export const et = {
  title: "All Fivesi doomino reeglid — kuidas mängida veebis",
  description: "Kuidas mängida All Fivesi doominot veebis: vabad otsad, ristkivi, punktid viiega jaguva summa eest, viimase kivi käimine, lukus voorud ja mängu lõpp.",
  lead: "All Fives: sobita kive vabadesse otstesse, teeni punkte iga kord, kui otste summa jagub viiega, ja mängi enda valitud punktisummani ({min} kuni {max} punkti) botide või päris mängijate vastu.",
  contents: "Sisukord",
  play: "Mängi: {game}",
  footer: "{game} on osa tasuta ja avatud lähtekoodiga brauserimängust {site}.",
  shareImageAlt: "All Fivesi laud keset vooru: ristikujuliselt laotud kivid, iga vaba otsa juures number, allservas mängija käsi ja All Fivesi embleem.",
  tableImageAlt: "All Fivesi laud mängus kolme boti vastu: ristkivist neljas suunas laotud kivid, iga vaba otsa juures number, käe kohal nende summa ja paremal kõigi nelja mängija punktid.",
  tableImageCaption: "Laud: iga otsa juures olev number näitab selle otsa praegust väärtust ja summa määrab, kas järgmine kivi annab punkte."
} as const satisfies FivesPageMessages;
