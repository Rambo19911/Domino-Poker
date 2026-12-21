import type { ClassicPageMessages } from "./types";

/** The public Classic Domino rules page's own texts, Latvian; the keys are English's (`en.ts`). */
export const lv = {
  title: "Classic Domino noteikumi — kā spēlēt klasisko domino internetā",
  description:
    "Kā spēlēt Classic Domino, klasisko domino četriem: izdale, kas sāk, gājieni un izlaišana, aizsprostots raunds, punkti, atvērtās istabas un banka.",
  lead: "Classic Domino: pieliec kauliņu pie virknes vaļējā gala, pirmais noliec visus savus kauliņus un spēlē līdz paša izvēlētam punktu skaitam, no {min} līdz {max}, pret botiem vai īstiem spēlētājiem.",
  contents: "Saturs",
  play: "Spēlēt {game}",
  footer: "{game} ir daļa no {site}, bezmaksas atvērtā pirmkoda pārlūka spēles.",
  shareImageAlt: "Classic Domino galds raunda vidū: kauliņu virkne centrā, spēlētāja kauliņi gar apakšmalu, rezultātu tabula ar virknes vaļējiem galiem un Classic Domino emblēma.",
  tableImageAlt: "Classic Domino galds pret trim botiem: centrā virknē nolikti seši kauliņi, gar apakšmalu spēlētāja kauliņi ar izceltiem liekamajiem, bet rezultātu tabulā redzami virknes vaļējie gali.",
  tableImageCaption: "Galds: virkne aug no abiem galiem, un rezultātu tabula rāda, kurus skaitļus var likt nākamos."
} as const satisfies ClassicPageMessages;
