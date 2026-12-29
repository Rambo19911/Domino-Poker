import type { TeamsPageMessages } from "./types";

export const et = {
  title: "Teams mängus {site}: ühine kassa, kristall ja boonused",
  titleFirst: "Teams mängus {site}: kümme mängijat, üks kassa, üks vapp",
  description: "Kuidas toimivad tiimid tasuta brauseripõhises doominomängus {site}: tiimi loomine, ühine kassa, kasvav kristall ja selle boonused.",
  descriptionFirst: "Kuidas toimivad tiimid tasuta brauseripõhises doominomängus {site}: tiimi loomine, vapp, ühine kassa ja tiimivestlus.",
  lead: "Mängus {site} saab kuni {members} mängijat moodustada tiimi. Neil on ühine mündikassa ja kristall, mis kasvab ning avab neile kõigile boonuseid.",
  leadFirst: "Mängus {site} saab kuni {members} mängijat moodustada tiimi, millel on vapp, ühine mündikassa ja oma vestlus.",
  leadCrystal: "Mängus {site} saab kuni {members} mängijat moodustada tiimi. Neil on ühine mündikassa ja kristall, mis kasvab ning toob kassasse münte.",
  contents: "Sisukord",
  coins: "Mündid on mänguraha. Neid ei saa osta ega müüa ning neil pole väljaspool mängu väärtust.",
  play: "Ava Teams",
  footer: "Teams on osa tasuta ja avatud lähtekoodiga brauserimängust {site}.",
  crestImageAlt: "Kümme doominokivi poolkaares tiimi vapi ümber: kuldne öökull rohelisel kilbil.",
  bankImageAlt: "Avatud seif täis kuldmünte, lisaks mustast marmorist lauale valgunud mündid.",
  shareImageAlt: "Suur kristall tiimivapiga marmoralusel, ümberringi väikesed pildid selle boonustest.",
  shareImageAltFirst: "Tiimi vapp: kuldne öökull kilbil, mustast marmorist alusel roheliste sammaste vahel.",
  shareImageAltCrystal: "Suur kristall tiimivapiga marmoralusel.",
  tableImageAlt: "Teamsi ekraan: vasakul kassa, taotlused ja liikmed, keskel kristall ning paremal tiimivestlus.",
  tableImageAltFirst: "Teamsi ekraan: vasakul kassa, taotlused ja liikmed, keskel tiimivapp ning paremal tiimivestlus.",
  tableImageCaption: "Teamsi ekraan: kassa ja liikmed, kristall ning vestlus.",
  tableImageCaptionFirst: "Teamsi ekraan: kassa ja liikmed, vapp ning vestlus."
} as const satisfies TeamsPageMessages;
