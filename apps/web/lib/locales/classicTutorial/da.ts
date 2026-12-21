import type { TutorialMessages } from "./types";

/** The first game's hints, Danish; the keys are English's (`en.ts`). */
export const da = {
  play: "Tryk på en oplyst brik for at lægge den: et af dens tal passer til en ende af rækken.",
  chooseEnd: "Denne brik passer i begge ender af rækken. Tryk på den ende, hvor den skal ligge.",
  clock: "En tur varer {seconds} sekunder. Derefter lægger spillet en brik for dig.",
  pass: "Ingen af dine brikker passer, så spillet melder pas for dig. Der er ingen brikker at trække.",
  roundWon: "Den, der lægger sin sidste brik, vinder runden og får øjnene i de andres hænder som point.",
  blocked: "Kan ingen lægge, vinder hånden med færrest øjne runden. Ved lighed får ingen point.",
  target: "Pointene lægges sammen runde for runde. Den, der først når {target}, vinder spillet.",
  skip: "Spring guiden over"
} as const satisfies TutorialMessages;
