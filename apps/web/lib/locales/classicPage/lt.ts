import type { ClassicPageMessages } from "./types";

/** The public Classic Domino rules page's own texts, Lithuanian. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const lt = {
  title: "Classic Domino taisyklės — kaip žaisti klasikinį domino internete",
  description: "Kaip žaisti Classic Domino, klasikinį domino keturiems: dalijimas, kas pradeda, ėjimai ir praleidimas, užblokuotas raundas, taškai, atviri kambariai ir bankas.",
  lead: "Classic Domino: dėkite kauliuką prie atviro eilės galo, pirmieji atsikratykite visų kauliukų ir žaiskite iki pasirinkto taškų skaičiaus, nuo {min} iki {max}, prieš botus arba tikrus žaidėjus.",
  contents: "Turinys",
  play: "Žaisti {game}",
  footer: "{game} yra {site} dalis — nemokamo atvirojo kodo naršyklės žaidimo.",
  shareImageAlt: "Domino Poker stalas raundo viduryje: keturios domino rankos aplink žalią stalą, kirtis centre, raundo rezultatų lentelė ir Domino Poker emblema."
} as const satisfies ClassicPageMessages;
