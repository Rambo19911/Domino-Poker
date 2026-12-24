import type { FivesPageMessages } from "./types";

export const lt = {
  title: "All Fives domino taisyklės — kaip žaisti internetu",
  description: "Kaip žaisti All Fives domino internetu: atviri galai, kryžkelė, taškai už 5 kartotinius, paskutinio kauliuko padėjimas, užblokuoti raundai ir partijos pabaiga.",
  lead: "All Fives: dėkite prie atvirų galų, gaukite taškų kaskart, kai jų suma dalijasi iš penkių, ir žaiskite prieš botus arba tikrus žaidėjus iki pasirinkto taškų skaičiaus — nuo {min} iki {max}.",
  contents: "Turinys",
  play: "Žaisti {game}",
  footer: "{game} yra nemokamo atvirojo kodo naršyklinio žaidimo {site} dalis.",
  shareImageAlt: "All Fives stalas raundo viduryje: kryžiumi sudėti kauliukai su skaičiumi prie kiekvieno atviro galo, žaidėjo kauliukai apačioje ir All Fives emblema.",
  tableImageAlt: "All Fives stalas žaidžiant prieš tris botus: nuo kryžkelės į keturias puses sudėti kauliukai, skaičius prie kiekvieno atviro galo, jų suma virš žaidėjo kauliukų ir visų keturių žaidėjų taškai dešinėje.",
  tableImageCaption: "Stalas: skaičius prie kiekvieno galo rodo, kiek tas galas dabar vertas, o suma lemia, ar kitas kauliukas atneš taškų."
} as const satisfies FivesPageMessages;
