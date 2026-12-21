import type { TutorialMessages } from "./types";

/** The first game's hints, Czech; the keys are English's (`en.ts`). */
export const cs = {
  play: "Klepněte na zvýrazněný kámen a vyložte ho: jedno z jeho čísel se shoduje s koncem řady.",
  chooseEnd: "Tento kámen sedí na oba konce řady. Klepněte na konec, kam ho chcete položit.",
  clock: "Na tah máte {seconds} s. Potom hra vyloží kámen za vás.",
  pass: "Žádný váš kámen nesedí, proto hra pasuje za vás. Žádné kameny k dobírání nejsou.",
  roundWon: "Kdo vyloží poslední kámen, vyhrává kolo a získá oka, která zůstala v rukou ostatních.",
  blocked: "Když nikdo nemůže hrát, vyhrává kolo ruka s nejméně oky. Při shodě nikdo nezíská body.",
  target: "Body se sčítají kolo za kolem. Hru vyhrává ten, kdo první získá {target}.",
  skip: "Přeskočit návod"
} as const satisfies TutorialMessages;
