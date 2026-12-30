import type { TeamsPageMessages } from "./types";

export const et = {
  title: "Teams mängus {site}: ühine kassa, kristall ja boonused",
  titleFirst: "Teams mängus {site}: kümme mängijat, üks kassa, üks vapp",
  description: "Kuidas toimivad tiimid tasuta brauseripõhises doominomängus {site}: tiimi loomine, ühine kassa, kasvav kristall ja selle boonused.",
  descriptionFirst: "Kuidas toimivad tiimid tasuta brauseripõhises doominomängus {site}: tiimi loomine, vapp, ühine kassa ja tiimivestlus.",
  lead: "Mängus {site} saab kuni {members} mängijat moodustada tiimi. Neil on ühine mündikassa ja kristall, mis kasvab ning avab neile kõigile boonuseid.",
  leadCrystal: "Mängus {site} saab kuni {members} mängijat moodustada tiimi. Neil on ühine mündikassa ja kristall, mis kasvab ning toob kassasse münte.",
  contents: "Sisukord",
  coins: "Mündid on mänguraha. Neid ei saa osta ega müüa ning neil pole väljaspool mängu väärtust.",
  play: "Ava Teams",
  footer: "Teams on osa tasuta ja avatud lähtekoodiga brauserimängust {site}.",
  crestImageAlt: "Kümme doominokivi poolkaares tiimi vapi ümber: kuldne öökull rohelisel kilbil.",
  bankImageAlt: "Avatud seif täis kuldmünte, lisaks mustast marmorist lauale valgunud mündid.",
  crystalImageAlt: "Suur kuldse krooniga violetne kristall ja selle ümber väiksemad sinised ja rohelised kristallid mustast marmorist alusel.",
  shareImageAlt: "Suur kristall tiimivapiga marmoralusel, ümberringi väikesed pildid selle boonustest.",
  shareImageAltCrystal: "Suur roheline kristall, mille sees on doominokivi, mustast marmorist ja kullast alusel sammaste vahel.",
  tableImageAlt: "Teamsi ekraan: vasakul kassa, taotlused ja liikmed, keskel kristall ning paremal tiimivestlus.",
  tableImageCaption: "Teamsi ekraan: kassa ja liikmed, kristall ning vestlus."
} as const satisfies TeamsPageMessages;
