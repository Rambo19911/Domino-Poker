import type { TutorialMessages } from "./types";

/** The first game's hints, Norwegian; the keys are English's (`en.ts`). */
export const no = {
  play: "Trykk på en opplyst brikke for å legge den: ett av tallene passer med en ende av raden.",
  chooseEnd: "Denne brikken passer i begge ender av raden. Trykk på enden der den skal ligge.",
  clock: "En tur varer {seconds} sekunder. Deretter legger spillet en brikke for deg.",
  pass: "Ingen av brikkene dine passer, så spillet står over for deg. Det er ingen brikker å trekke.",
  roundWon: "Den som legger sin siste brikke, vinner runden og får øynene på de andres hender som poeng.",
  blocked: "Kan ingen legge, vinner hånden med færrest øyne runden. Ved likt får ingen poeng.",
  target: "Poengene legges sammen runde for runde. Den som først når {target}, vinner spillet.",
  skip: "Hopp over veiledningen"
} as const satisfies TutorialMessages;
