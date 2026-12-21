import type { TutorialMessages } from "./types";

/** The first game's hints, Latvian; the keys are English's (`en.ts`). */
export const lv = {
  play: "Pieskaries izgaismotam kauliņam, lai to noliktu: viens no tā skaitļiem sakrīt ar virknes galu.",
  chooseEnd: "Šis kauliņš der abos virknes galos. Pieskaries galam, kurā to likt.",
  clock: "Gājienam ir {seconds} s. Pēc tam spēle noliek kauliņu tavā vietā.",
  pass: "Neviens tavs kauliņš neder, tāpēc spēle izlaiž gājienu tavā vietā. Kauliņus klāt neņem.",
  roundWon: "Kas noliek pēdējo kauliņu, uzvar raundu un saņem punktus par acīm pārējo rokās.",
  blocked: "Ja neviens nevar likt, raundu uzvar roka ar vismazāk acīm. Ja tādas ir vairākas, punktu nav.",
  target: "Punkti krājas no raunda uz raundu. Spēli uzvar pirmais, kas sasniedz {target}.",
  skip: "Izlaist pamācību"
} as const satisfies TutorialMessages;
