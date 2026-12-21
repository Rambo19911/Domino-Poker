import type { ClassicPageMessages } from "./types";

/** The public Classic Domino rules page's own texts, Hungarian. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const hu = {
  title: "A Classic Domino szabályai — így játszhatsz klasszikus dominót online",
  description: "Így játszd a Classic Domino játékot, a klasszikus dominót négy játékosnak: osztás, ki kezd, lépések és passz, elakadt kör, pontok, nyitott szobák és kassza.",
  lead: "Classic Domino: illeszd a köveket a sor nyitott végeihez, fogyjon el elsőként az összes köved, és játssz az általad választott pontszámig, {min} és {max} között, gépek vagy valódi játékosok ellen.",
  contents: "Tartalom",
  play: "Játssz a {game} játékkal",
  footer: "A {game} a {site} része, amely ingyenes, nyílt forráskódú böngészős játék.",
  shareImageAlt: "A Domino Poker asztala egy kör közepén: négy dominókéz egy zöld asztal körül, az ütés középen, a kör eredménytáblája és a Domino Poker emblémája."
} as const satisfies ClassicPageMessages;
