import type { TeamsPageMessages } from "./types";

export const et = {
  title: "Teams mängus {site}: ühine kassa, kristall ja boonused",
  description: "Kuidas toimivad tiimid tasuta brauseripõhises doominomängus {site}: tiimi loomine, ühine kassa, kasvav kristall ja selle boonused.",
  lead: "Mängus {site} saab kuni {members} mängijat moodustada tiimi. Neil on ühine mündikassa ja kristall, mis kasvab ning avab neile kõigile boonuseid.",
  contents: "Sisukord",
  coins: "Mündid on mänguraha. Neid ei saa osta ega müüa ning neil pole väljaspool mängu väärtust.",
  play: "Ava Teams",
  footer: "Teams on osa tasuta ja avatud lähtekoodiga brauserimängust {site}.",
  crestImageAlt: "Kümme doominokivi poolkaares tiimi vapi ümber: kuldne öökull rohelisel kilbil.",
  bankImageAlt: "Avatud seif täis kuldmünte, lisaks mustast marmorist lauale valgunud mündid.",
  crystalImageAlt: "Suur kuldse krooniga violetne kristall ja selle ümber väiksemad sinised ja rohelised kristallid mustast marmorist alusel.",
  bonusesImageAlt: "Doominokivi ümmargusel mustast marmorist laual: selle ümber paiskuvad välja violetsed, sinised ja rohelised kristallid.",
  rankImageAlt: "Mustast marmorist poodium kolme tiimi vappidega: kuldne öökull kõrgeimal astmel kümnest doominokivist kaare all, vasakul lõvi ja paremal lohe.",
  shareImageAlt: "Suur kuldse krooniga violetne kristall mustast marmorist alusel ja selle ümber väikesed pildid kristalli kümnest boonusest.",
  tableImageAlt: "Teamsi ekraan: vasakul kassa, taotlused ja liikmed, keskel kristall koos oma kümne boonusega ja paremal tiimi vestlus.",
  tableImageCaption: "Teamsi ekraan: kassa ja liikmed, kristall ning vestlus."
} as const satisfies TeamsPageMessages;
