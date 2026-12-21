import type { TutorialMessages } from "./types";

/** The first game's hints, Lithuanian; the keys are English's (`en.ts`). */
export const lt = {
  play: "Palieskite paryškintą kauliuką, kad jį padėtumėte: vienas jo skaičius sutampa su eilės galu.",
  chooseEnd: "Šis kauliukas tinka abiem eilės galams. Palieskite galą, prie kurio jį dėti.",
  clock: "Ėjimui skirta {seconds} s. Po to žaidimas padeda kauliuką už jus.",
  pass: "Netinka nė vienas jūsų kauliukas, todėl žaidimas ėjimą praleidžia už jus. Traukti nėra iš ko.",
  roundWon: "Kas padeda paskutinį kauliuką, laimi raundą ir gauna taškus už akis, likusias kitų rankose.",
  blocked: "Kai niekas negali eiti, raundą laimi ranka su mažiausiai akių. Lygiųjų atveju taškų nėra.",
  target: "Taškai kaupiasi raundas po raundo. Žaidimą laimi pirmasis, surinkęs {target}.",
  skip: "Praleisti mokymą"
} as const satisfies TutorialMessages;
