import type { TutorialMessages } from "./types";

/** The first game's hints, German; the keys are English's (`en.ts`). */
export const de = {
  play: "Tippe einen leuchtenden Stein an: Eine seiner Zahlen passt an ein Ende der Reihe.",
  chooseEnd: "Dieser Stein passt an beide Enden der Reihe. Tippe das Ende an, an das er soll.",
  clock: "Ein Zug dauert {seconds} Sekunden. Danach legt das Spiel einen Stein für dich.",
  pass: "Keiner deiner Steine passt, also passt das Spiel für dich. Nachziehen gibt es nicht.",
  roundWon: "Wer seinen letzten Stein legt, gewinnt die Runde und bekommt die Augen der anderen Hände.",
  blocked: "Kann keiner legen, gewinnt, wer die wenigsten Augen hat. Gleichstand: keine Punkte.",
  target: "Die Punkte zählen über alle Runden. Wer zuerst {target} erreicht, gewinnt das Spiel.",
  skip: "Tutorial überspringen"
} as const satisfies TutorialMessages;
