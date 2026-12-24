import type { FivesPageMessages } from "./types";

export const nl = {
  title: "All Fives-domino — Spelregels en hoe je het online speelt",
  description: "Zo speel je All Fives online: open uiteinden, de kruissteen, punten voor veelvouden van vijf, uit zijn, geblokkeerde rondes en het einde van het potje.",
  lead: "All Fives: leg aan op de open uiteinden, scoor telkens als ze samen een veelvoud van vijf zijn en speel tot het aantal punten dat je kiest, van {min} tot {max}, tegen bots of echte spelers.",
  contents: "Inhoud",
  play: "Speel {game}",
  footer: "{game} is onderdeel van {site}, een gratis opensource-browserspel.",
  shareImageAlt: "Een All Fives-tafel midden in een ronde: stenen in een kruis gelegd met een getal bij elk open uiteinde, de hand van de speler onderaan en het All Fives-embleem.",
  tableImageAlt: "Een All Fives-tafel in een potje tegen drie bots: stenen vanuit de kruissteen in vier richtingen gelegd, een getal bij elk open uiteinde, de som ervan boven de hand en rechts de punten van alle vier de spelers.",
  tableImageCaption: "De tafel: het getal bij elk uiteinde geeft aan voor hoeveel het nu meetelt, en de som bepaalt of de volgende steen punten oplevert."
} as const satisfies FivesPageMessages;
