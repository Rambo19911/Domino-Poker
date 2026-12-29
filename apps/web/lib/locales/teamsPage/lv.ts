import type { TeamsPageMessages } from "./types";

export const lv = {
  title: "Teams spēlē {site}: viena banka, kristāls un kopīgi bonusi",
  titleFirst: "Teams spēlē {site}: desmit spēlētāji, banka un ģerbonis",
  description: "Kā darbojas komandas spēlē {site} (bezmaksas tiešsaistes domino spēle pārlūkā): komandas izveide, kopīgā banka, augošais kristāls un tā bonusi.",
  descriptionFirst: "Kā darbojas komandas spēlē {site} (bezmaksas tiešsaistes domino spēle pārlūkā): komandas izveide, ģerbonis, kopīgā banka un komandas čats.",
  lead: "Spēlē {site} komandā var apvienoties līdz {members} spēlētājiem. Viņiem ir kopīga monētu banka un kristāls, kas aug un atver bonusus visiem.",
  leadFirst: "Spēlē {site} komandā var apvienoties līdz {members} spēlētājiem, kuriem ir ģerbonis, kopīga monētu banka un savs čats.",
  leadCrystal: "Spēlē {site} komandā var apvienoties līdz {members} spēlētājiem. Viņiem ir kopīga monētu banka un kristāls, kas aug un izmaksā monētas bankā.",
  contents: "Saturs",
  coins: "Monētas ir spēles nauda. Tās nevar nopirkt vai pārdot, un ārpus spēles tām nav vērtības.",
  play: "Atvērt Teams",
  footer: "Teams ir daļa no {site} — bezmaksas atvērtā koda spēles pārlūkā.",
  crestImageAlt: "Desmit domino kauliņi puslokā ap komandas ģerboni: zelta pūce uz zaļa vairoga.",
  bankImageAlt: "Atvērts seifs, pilns ar zelta monētām, un tās izbirušas arī uz melna marmora galda.",
  shareImageAlt: "Liels kristāls uz marmora pjedestāla ar komandas ģerboni, un tam apkārt — mazi bonusu attēli.",
  shareImageAltFirst: "Komandas ģerbonis: vairogs ar zelta pūci uz melna marmora pjedestāla starp zaļām kolonnām.",
  shareImageAltCrystal: "Liels kristāls uz marmora pjedestāla ar komandas ģerboni.",
  tableImageAlt: "Teams ekrāns: banka, lūgumi un dalībnieki kreisajā pusē, kristāls vidū un komandas čats labajā pusē.",
  tableImageAltFirst: "Teams ekrāns: banka, lūgumi un dalībnieki kreisajā pusē, komandas ģerbonis vidū un komandas čats labajā pusē.",
  tableImageCaption: "Teams ekrāns: banka un dalībnieki, kristāls un čats.",
  tableImageCaptionFirst: "Teams ekrāns: banka un dalībnieki, ģerbonis un čats."
} as const satisfies TeamsPageMessages;
