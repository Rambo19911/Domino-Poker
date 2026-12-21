import type { TutorialMessages } from "./types";

/** The first game's hints, Romanian; the keys are English's (`en.ts`). */
export const ro = {
  play: "Atinge o piesă luminată: unul dintre numerele ei se potrivește cu un capăt al șirului.",
  chooseEnd: "Piesa aceasta se potrivește la ambele capete ale șirului. Atinge capătul unde vrei s-o pui.",
  clock: "Un rând durează {seconds} s. Apoi jocul pune o piesă în locul tău.",
  pass: "Nicio piesă a ta nu se potrivește, așa că jocul pasează în locul tău. Nu există piese de tras.",
  roundWon: "Cine își pune ultima piesă câștigă runda și ia punctele rămase în mâinile celorlalți.",
  blocked: "Dacă nimeni nu poate juca, câștigă mâna cu mai puține puncte. La egalitate, niciun punct.",
  target: "Punctele se adună de la o rundă la alta. Câștigă jocul primul care ajunge la {target}.",
  skip: "Sari peste tutorial"
} as const satisfies TutorialMessages;
