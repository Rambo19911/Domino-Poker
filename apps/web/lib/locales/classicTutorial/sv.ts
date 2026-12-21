import type { TutorialMessages } from "./types";

/** The first game's hints, Swedish; the keys are English's (`en.ts`). */
export const sv = {
  play: "Tryck på en upplyst bricka för att lägga den: ett av dess tal passar mot en ände av raden.",
  chooseEnd: "Den här brickan passar i radens båda ändar. Tryck på änden där den ska ligga.",
  clock: "En tur varar {seconds} sekunder. Sedan lägger spelet en bricka åt dig.",
  pass: "Ingen av dina brickor passar, så spelet passar åt dig. Det finns inga brickor att dra.",
  roundWon: "Den som lägger sin sista bricka vinner ronden och får prickarna i de andras händer.",
  blocked: "Kan ingen lägga vinner handen med minst prickar ronden. Vid lika får ingen poäng.",
  target: "Poängen läggs ihop rond för rond. Den som först når {target} vinner spelet.",
  skip: "Hoppa över guiden"
} as const satisfies TutorialMessages;
