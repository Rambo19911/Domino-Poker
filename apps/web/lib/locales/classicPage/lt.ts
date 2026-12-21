import type { ClassicPageMessages } from "./types";

/** The public Classic Domino rules page's own texts, Lithuanian. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const lt = {
  title: "Classic Domino taisyklės — kaip žaisti klasikinį domino internete",
  description: "Kaip žaisti Classic Domino, klasikinį domino keturiems: dalijimas, kas pradeda, ėjimai ir praleidimas, užblokuotas raundas, taškai, atviri kambariai ir bankas.",
  lead: "Classic Domino: dėkite kauliuką prie atviro eilės galo, pirmieji atsikratykite visų kauliukų ir žaiskite iki pasirinkto taškų skaičiaus, nuo {min} iki {max}, prieš botus arba tikrus žaidėjus.",
  contents: "Turinys",
  play: "Žaisti {game}",
  footer: "{game} yra {site} dalis — nemokamo atvirojo kodo naršyklės žaidimo.",
  shareImageAlt: "Classic Domino stalas raundo viduryje: kauliukų eilė centre, žaidėjo kauliukai apačioje, taškų lentelė su atvirais eilės galais ir Classic Domino emblema.",
  tableImageAlt: "Classic Domino stalas prieš tris botus: šeši kauliukai eilėje stalo centre, žaidėjo kauliukai apačioje su paryškintais tinkamais kauliukais ir taškų lentelė, rodanti atvirus eilės galus.",
  tableImageCaption: "Stalas: eilė auga iš abiejų galų, o taškų lentelė rodo, kuriuos skaičius galima dėti toliau."
} as const satisfies ClassicPageMessages;
