import type { TutorialMessages } from "./types";

/** The first game's hints, Polish; the keys are English's (`en.ts`). */
export const pl = {
  play: "Dotknij podświetlonej kostki, aby ją wyłożyć: jedna z jej liczb pasuje do końca rzędu.",
  chooseEnd: "Ta kostka pasuje do obu końców rzędu. Dotknij końca, do którego ma trafić.",
  clock: "Na ruch masz {seconds} s. Potem gra wyłoży kostkę za Ciebie.",
  pass: "Żadna Twoja kostka nie pasuje, więc gra pasuje za Ciebie. Nie ma kostek do dobrania.",
  roundWon: "Kto wyłoży ostatnią kostkę, wygrywa rundę i dostaje oczka, które zostały innym na rękach.",
  blocked: "Nikt nie może zagrać: wygrywa ręka z najmniejszą sumą oczek. Remis nie daje punktów.",
  target: "Punkty sumują się z rundy na rundę. Grę wygrywa ten, kto pierwszy zdobędzie {target}.",
  skip: "Pomiń samouczek"
} as const satisfies TutorialMessages;
