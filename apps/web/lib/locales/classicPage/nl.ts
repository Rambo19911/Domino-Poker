import type { ClassicPageMessages } from "./types";

/** The public Classic Domino rules page's own texts, Dutch. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const nl = {
  title: "Regels van Classic Domino — zo speel je klassiek domino online",
  description: "Zo speel je Classic Domino, klassiek domino voor vier: het delen, wie begint, beurten en passen, geblokkeerde ronde, punten, open kamers en de pot.",
  contents: "Inhoud",
  play: "{game} spelen",
  footer: "{game} hoort bij {site}, een gratis opensource-browserspel.",
  shareImageAlt: "De tafel van Domino Poker midden in een ronde: vier dominohanden rond een groene tafel, de slag in het midden, het scorebord van de ronde en het embleem van Domino Poker."
} as const satisfies ClassicPageMessages;
