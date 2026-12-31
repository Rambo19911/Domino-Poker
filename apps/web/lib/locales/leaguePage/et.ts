import type { LeaguePageMessages } from "./types";

export const et = {
  title: "{league}: tasuta igapäevane doominomäng – {site}",
  description: "Kuidas toimib nädala liiga mängus {site}: üks lühike mäng päevas, samad kivid kogu grupile, kümme kivi tasemetena ja auhind müntides.",
  lead: "Mängu {site} nädala liigas mängid iga päev {rounds} vooru botide vastu. Kõik sinu grupis saavad samad kivid, nii et tulemusi saab võrrelda.",
  account: "Liigas mängimiseks on vaja tasuta kontot.",
  contents: "Sisukord",
  coins: "Mündid on mänguraha. Neid ei saa osta ega müüa ning neil pole väljaspool mängu väärtust.",
  play: "Ava liiga",
  footer: "{league} on osa tasuta ja avatud lähtekoodiga brauserimängust {site}.",
  shareImageAlt: "Kümme trepina seatud must-kuldset tulpa, igaühel doominokivi, üks neist valgustatud.",
  tableImageAlt: "Liiga aken: kümme tulpa tasemete kividega, nädala punktid ja grupi tabel.",
  tableImageCaption: "Liiga aken: tasemed, sinu nädal ja sinu grupp."
} as const satisfies LeaguePageMessages;
