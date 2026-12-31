import type { TeamsPageMessages } from "./types";

export const lv = {
  title: "Teams spēlē {site}: viena banka, kristāls un kopīgi bonusi",
  description: "Kā darbojas komandas spēlē {site} (bezmaksas tiešsaistes domino spēle pārlūkā): komandas izveide, kopīgā banka, augošais kristāls un tā bonusi.",
  lead: "Spēlē {site} komandā var apvienoties līdz {members} spēlētājiem. Viņiem ir kopīga monētu banka un kristāls, kas aug un atver bonusus visiem.",
  contents: "Saturs",
  coins: "Monētas ir spēles nauda. Tās nevar nopirkt vai pārdot, un ārpus spēles tām nav vērtības.",
  play: "Atvērt Teams",
  footer: "Teams ir daļa no {site} — bezmaksas atvērtā koda spēles pārlūkā.",
  crestImageAlt: "Desmit domino kauliņi puslokā ap komandas ģerboni: zelta pūce uz zaļa vairoga.",
  bankImageAlt: "Atvērts seifs, pilns ar zelta monētām, un tās izbirušas arī uz melna marmora galda.",
  crystalImageAlt: "Liels violets kristāls ar zelta kroni un mazāki zili un zaļi kristāli tam apkārt uz melna marmora pamatnes.",
  bonusesImageAlt: "Domino kauliņš uz apaļa melna marmora galda, un ap to izšaujas violeti, zili un zaļi kristāli.",
  rankImageAlt: "Melna marmora pjedestāls ar trīs komandu ģerboņiem: zelta pūce uz augstākā pakāpiena zem desmit domino kauliņu arkas, lauva kreisajā pusē un pūķis labajā pusē.",
  shareImageAlt: "Liels violets kristāls ar zelta kroni uz melna marmora pjedestāla, un tam apkārt — mazi tā desmit bonusu attēli.",
  tableImageAlt: "Teams ekrāns: banka, lūgumi un dalībnieki kreisajā pusē, kristāls ar desmit bonusiem vidū un komandas čats labajā pusē.",
  tableImageCaption: "Teams ekrāns: banka un dalībnieki, kristāls un čats."
} as const satisfies TeamsPageMessages;
