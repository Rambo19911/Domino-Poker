import type { TutorialMessages } from "./types";

/** The first game's hints, Spanish; the keys are English's (`en.ts`). */
export const es = {
  play: "Toca una ficha iluminada para jugarla: uno de sus números coincide con un extremo de la línea.",
  chooseEnd: "Esta ficha encaja en los dos extremos de la línea. Toca el extremo donde ponerla.",
  clock: "Un turno dura {seconds} segundos. Después, el juego coloca una ficha por ti.",
  pass: "Ninguna de tus fichas encaja, así que el juego pasa por ti. No hay fichas para robar.",
  roundWon: "Quien coloca su última ficha gana la ronda y suma los puntos que quedan en las otras manos.",
  blocked: "Si nadie puede jugar, gana la ronda la mano con menos puntos. Si hay empate, nadie suma.",
  target: "Los puntos se acumulan ronda tras ronda. Gana la partida el primero en llegar a {target}.",
  skip: "Saltar tutorial"
} as const satisfies TutorialMessages;
