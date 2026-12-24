import type { PyramidPageMessages } from "./types";

export const et = {
  title: "Daily Pyramid: tasuta doominopasjanss, üks mõistatus päevas",
  description: "Tasuta doominopasjanss otse brauseris. Lahenda 28 kivist püramiid, eemaldades paare summaga 12. Iga päev kõigile üks uus mõistatus ja lõputu harjutamine.",
  lead: "Daily Pyramid on doominomõistatus ühele: {tiles} avatud kivi {rows} reas, {pockets} taskut ja üks küsimus. Kui väheste kõrvalepanekutega hakkama saad?",
  contents: "Sisukord",
  play: "Mängi {game}i",
  footer: "{game} on osa tasuta ja avatud lähtekoodiga brauserimängust {site}.",
  shareImageAlt: "Seitsmerealine doominokividest püramiid laual ja Daily Pyramidi embleem.",
  tableImageAlt: "28 doominokivist püramiid seitsmes reas, alumine rida vaba, selle all kaks tühja taskut ja kõrval päeva parimad tulemused.",
  tableImageCaption: "Laud: vabad kivid on heledad, kaetud kivid tumedad ja kaks taskut ootavad püramiidi all."
} as const satisfies PyramidPageMessages;
