import type { TutorialMessages } from "./types";

/** The first game's hints, Slovak; the keys are English's (`en.ts`). */
export const sk = {
  play: "Ťuknite na zvýraznený kameň a vyložte ho: jedno z jeho čísel sa zhoduje s koncom radu.",
  chooseEnd: "Tento kameň pasuje na oba konce radu. Ťuknite na koniec, kam ho chcete položiť.",
  clock: "Na ťah máte {seconds} s. Potom hra vyloží kameň za vás.",
  pass: "Žiadny váš kameň nepasuje, preto hra pasuje za vás. Žiadne kamene na doberanie nie sú.",
  roundWon: "Kto vyloží posledný kameň, vyhráva kolo a získa oká, ktoré zostali v rukách ostatných.",
  blocked: "Keď nikto nemôže hrať, vyhráva kolo ruka s najmenej okami. Pri zhode nikto nezíska body.",
  target: "Body sa sčítavajú kolo za kolom. Hru vyhráva ten, kto prvý získa {target}.",
  skip: "Preskočiť návod"
} as const satisfies TutorialMessages;
