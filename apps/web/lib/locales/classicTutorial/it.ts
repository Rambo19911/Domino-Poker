import type { TutorialMessages } from "./types";

/** The first game's hints, Italian; the keys are English's (`en.ts`). */
export const it = {
  play: "Tocca una tessera illuminata: uno dei suoi numeri corrisponde a un'estremità della fila.",
  chooseEnd: "Questa tessera va bene a entrambe le estremità della fila. Tocca quella dove metterla.",
  clock: "Un turno dura {seconds} secondi. Poi il gioco cala una tessera per te.",
  pass: "Nessuna tua tessera va bene, quindi il gioco passa per te. Non ci sono tessere da pescare.",
  roundWon: "Chi cala l'ultima tessera vince la mano e segna i punti delle tessere rimaste agli altri.",
  blocked: "Se nessuno può giocare, vince la mano chi ha meno punti sulle tessere. Alla pari nessuno segna.",
  target: "I punti si sommano di mano in mano. Vince la partita il primo che arriva a {target}.",
  skip: "Salta il tutorial"
} as const satisfies TutorialMessages;
