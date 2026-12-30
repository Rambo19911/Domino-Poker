import type { TeamsPageMessages } from "./types";

export const lv = {
  title: "Teams spēlē {site}: viena banka, kristāls un kopīgi bonusi",
  titleFirst: "Teams spēlē {site}: desmit spēlētāji, banka un ģerbonis",
  description: "Kā darbojas komandas spēlē {site} (bezmaksas tiešsaistes domino spēle pārlūkā): komandas izveide, kopīgā banka, augošais kristāls un tā bonusi.",
  descriptionFirst: "Kā darbojas komandas spēlē {site} (bezmaksas tiešsaistes domino spēle pārlūkā): komandas izveide, ģerbonis, kopīgā banka un komandas čats.",
  lead: "Spēlē {site} komandā var apvienoties līdz {members} spēlētājiem. Viņiem ir kopīga monētu banka un kristāls, kas aug un atver bonusus visiem.",
  leadCrystal: "Spēlē {site} komandā var apvienoties līdz {members} spēlētājiem. Viņiem ir kopīga monētu banka un kristāls, kas aug un izmaksā monētas bankā.",
  contents: "Saturs",
  coins: "Monētas ir spēles nauda. Tās nevar nopirkt vai pārdot, un ārpus spēles tām nav vērtības.",
  play: "Atvērt Teams",
  footer: "Teams ir daļa no {site} — bezmaksas atvērtā koda spēles pārlūkā.",
  crestImageAlt: "Desmit domino kauliņi puslokā ap komandas ģerboni: zelta pūce uz zaļa vairoga.",
  bankImageAlt: "Atvērts seifs, pilns ar zelta monētām, un tās izbirušas arī uz melna marmora galda.",
  crystalImageAlt: "Liels violets kristāls ar zelta kroni un mazāki zili un zaļi kristāli tam apkārt uz melna marmora pamatnes.",
  shareImageAlt: "Liels kristāls uz marmora pjedestāla ar komandas ģerboni, un tam apkārt — mazi bonusu attēli.",
  shareImageAltCrystal: "Liels zaļš kristāls ar domino kauliņu iekšpusē uz melna marmora un zelta pamatnes starp kolonnām.",
  tableImageAlt: "Teams ekrāns: banka, lūgumi un dalībnieki kreisajā pusē, kristāls vidū un komandas čats labajā pusē.",
  tableImageCaption: "Teams ekrāns: banka un dalībnieki, kristāls un čats."
} as const satisfies TeamsPageMessages;
