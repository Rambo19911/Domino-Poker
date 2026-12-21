import type { TutorialMessages } from "./types";

/** The first game's hints, Dutch; the keys are English's (`en.ts`). */
export const nl = {
  play: "Tik op een oplichtende steen: een van zijn getallen past bij een uiteinde van de rij.",
  chooseEnd: "Deze steen past aan beide uiteinden van de rij. Tik op het uiteinde waar hij moet komen.",
  clock: "Een beurt duurt {seconds} seconden. Daarna legt het spel een steen voor je.",
  pass: "Geen van je stenen past, dus het spel past voor je. Er zijn geen stenen om bij te trekken.",
  roundWon: "Wie zijn laatste steen legt, wint de ronde en krijgt de ogen uit de andere handen als punten.",
  blocked: "Kan niemand leggen, dan wint de hand met de minste ogen. Bij gelijkspel scoort niemand.",
  target: "De punten tellen ronde na ronde op. Wie als eerste {target} haalt, wint het spel.",
  skip: "Uitleg overslaan"
} as const satisfies TutorialMessages;
