import type { TutorialMessages } from "./types";

/** The first game's hints, Estonian; the keys are English's (`en.ts`). */
export const et = {
  play: "Puuduta esile tõstetud kivi, et see käia: üks selle numbritest sobib rea otsaga.",
  chooseEnd: "See kivi sobib rea mõlemasse otsa. Puuduta otsa, kuhu see panna.",
  clock: "Käiguks on aega {seconds} s. Pärast seda käib mäng sinu eest ühe kivi.",
  pass: "Ükski sinu kivi ei sobi, seega jätab mäng käigu sinu eest vahele. Juurde võtta pole midagi.",
  roundWon: "Kes käib oma viimase kivi, võidab vooru ja saab punktideks teiste kätte jäänud silmad.",
  blocked: "Kui keegi ei saa käia, võidab vooru käsi, kus on kõige vähem silmi. Viigi korral punkte ei saa.",
  target: "Punktid kogunevad voorust vooru. Mängu võidab see, kes saab esimesena {target} punkti.",
  skip: "Jäta õpetus vahele"
} as const satisfies TutorialMessages;
