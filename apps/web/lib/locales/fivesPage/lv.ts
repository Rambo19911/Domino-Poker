import type { FivesPageMessages } from "./types";

export const lv = {
  title: "All Fives domino noteikumi — kā spēlēt tiešsaistē",
  description: "Kā spēlēt All Fives domino tiešsaistē: atvērtie gali, krustojums, punkti par summu, kas dalās ar pieciem, iziešana, aizsprostoti raundi un spēles beigas.",
  lead: "All Fives: liec kauliņus pie atvērtajiem galiem, gūsti punktus ikreiz, kad to summa dalās ar pieciem, un spēlē līdz izvēlētajam punktu skaitam — no {min} līdz {max} — pret botiem vai īstiem spēlētājiem.",
  contents: "Saturs",
  play: "Spēlēt {game}",
  footer: "{game} ir daļa no {site} — bezmaksas atvērtā pirmkoda pārlūka spēles.",
  shareImageAlt: "All Fives galds raunda vidū: krustā izlikti kauliņi ar skaitli pie katra atvērtā gala, spēlētāja kauliņi gar apakšmalu un All Fives emblēma.",
  tableImageAlt: "All Fives galds spēlē pret trim botiem: no krustojuma četros virzienos izlikti kauliņi, skaitlis pie katra atvērtā gala, to summa virs spēlētāja kauliņiem un visu četru spēlētāju punkti labajā pusē.",
  tableImageCaption: "Galds: skaitlis pie katra gala rāda tā pašreizējo vērtību, un summa nosaka, vai nākamais kauliņš dos punktus."
} as const satisfies FivesPageMessages;
