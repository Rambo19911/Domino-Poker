import type { ClassicPageMessages } from "./types";

/** The public Classic Domino rules page's own texts, Hungarian. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const hu = {
  title: "A Classic Domino szabályai — így játszhatsz klasszikus dominót online",
  description: "Így játszd a Classic Domino játékot, a klasszikus dominót négy játékosnak: osztás, ki kezd, lépések és passz, elakadt kör, pontok, nyitott szobák és kassza.",
  lead: "Classic Domino: illeszd a köveket a sor nyitott végeihez, fogyjon el elsőként az összes köved, és játssz az általad választott pontszámig, {min} és {max} között, gépek vagy valódi játékosok ellen.",
  contents: "Tartalom",
  play: "Játssz a {game} játékkal",
  footer: "A {game} a {site} része, amely ingyenes, nyílt forráskódú böngészős játék.",
  shareImageAlt: "Egy Classic Domino asztal a kör közepén: a kövek sora középen, a játékos keze alul, a ponttábla a nyitott végekkel és a Classic Domino emblémája.",
  tableImageAlt: "Egy Classic Domino asztal három gép ellen: hat kő egy sorban középen, alul a játékos keze a kijátszható kövek kiemelésével, és a ponttábla, amely a nyitott végeket mutatja.",
  tableImageCaption: "Az asztal: a sor mindkét végén nő, a ponttábla pedig megmutatja, mely számokat lehet legközelebb letenni."
} as const satisfies ClassicPageMessages;
