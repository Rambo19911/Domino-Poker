import type { ClassicPageMessages } from "./types";

/** The public Classic Domino rules page's own texts, Dutch. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const nl = {
  title: "Regels van Classic Domino — zo speel je klassiek domino online",
  description: "Zo speel je Classic Domino, klassiek domino voor vier: het delen, wie begint, beurten en passen, geblokkeerde ronde, punten, open kamers en de pot.",
  lead: "Classic Domino: leg stenen aan de open uiteinden van de rij, raak als eerste al je stenen kwijt en speel tot het aantal punten dat je kiest, van {min} tot {max}, tegen bots of echte spelers.",
  contents: "Inhoud",
  play: "{game} spelen",
  footer: "{game} hoort bij {site}, een gratis opensource-browserspel.",
  shareImageAlt: "De tafel van Domino Poker midden in een ronde: vier dominohanden rond een groene tafel, de slag in het midden, het scorebord van de ronde en het embleem van Domino Poker."
} as const satisfies ClassicPageMessages;
