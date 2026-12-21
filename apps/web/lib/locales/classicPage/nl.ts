import type { ClassicPageMessages } from "./types";

/** The public Classic Domino rules page's own texts, Dutch. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const nl = {
  title: "Regels van Classic Domino — zo speel je klassiek domino online",
  description: "Zo speel je Classic Domino, klassiek domino voor vier: het delen, wie begint, beurten en passen, geblokkeerde ronde, punten, open kamers en de pot.",
  lead: "Classic Domino: leg stenen aan de open uiteinden van de rij, raak als eerste al je stenen kwijt en speel tot het aantal punten dat je kiest, van {min} tot {max}, tegen bots of echte spelers.",
  contents: "Inhoud",
  play: "{game} spelen",
  footer: "{game} hoort bij {site}, een gratis opensource-browserspel.",
  shareImageAlt: "Een tafel van Classic Domino midden in een ronde: de rij stenen in het midden, de hand van de speler onderaan, het scorebord met de open uiteinden en het embleem van Classic Domino.",
  tableImageAlt: "Een tafel van Classic Domino tegen drie bots: zes stenen op een rij in het midden, de hand van de speler onderaan met de speelbare stenen uitgelicht en het scorebord dat de open uiteinden toont.",
  tableImageCaption: "De tafel: de rij groeit aan beide uiteinden, en het scorebord toont welke getallen hierna gespeeld kunnen worden."
} as const satisfies ClassicPageMessages;
