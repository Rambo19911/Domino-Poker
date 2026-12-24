import type { PyramidPageMessages } from "./types";

export const lv = {
  title: "Daily Pyramid: bezmaksas domino pasjanss, viena mīkla dienā",
  description: "Bezmaksas tiešsaistes domino pasjanss pārlūkā. Atrisini 28 kauliņu piramīdu, noņemot pārus ar summu 12. Viena jauna mīkla dienā visiem un nebeidzams treniņš.",
  lead: "Daily Pyramid ir domino mīkla vienam: {tiles} atklāti kauliņi {rows} rindās, {pockets} kabatas un viens jautājums. Ar cik maz atlikšanām tu iztiksi?",
  contents: "Saturs",
  play: "Spēlēt {game}",
  footer: "{game} ir daļa no {site} — bezmaksas atvērtā pirmkoda pārlūka spēles.",
  shareImageAlt: "Domino kauliņu piramīda septiņās rindās uz galda un Daily Pyramid emblēma.",
  tableImageAlt: "28 domino kauliņu piramīda septiņās rindās: apakšējā rinda ir brīva, zem tās ir divas tukšas kabatas, bet blakus — dienas labākie rezultāti.",
  tableImageCaption: "Galds: brīvie kauliņi ir gaiši, pārklātie — tumši un zem piramīdas gaida abas kabatas."
} as const satisfies PyramidPageMessages;
