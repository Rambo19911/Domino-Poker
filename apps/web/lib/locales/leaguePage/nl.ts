import type { LeaguePageMessages } from "./types";

export const nl = {
  title: "{league}: gratis dagelijks dominospel in {site}",
  description: "Hoe de weekcompetitie van {site} werkt: één kort potje per dag, dezelfde stenen voor de hele groep, tien stenen als levels en een prijs in munten.",
  lead: "In de weekcompetitie van {site} speel je {rounds} rondes per dag tegen bots. Iedereen in je groep krijgt dezelfde stenen, zodat de resultaten vergeleken kunnen worden.",
  account: "Je hebt een gratis account nodig om in de competitie te spelen.",
  contents: "Inhoud",
  coins: "De munten zijn speelgeld. Ze kunnen niet worden gekocht of verkocht en hebben geen waarde buiten het spel.",
  play: "Open de competitie",
  footer: "De {league} is onderdeel van {site}, een gratis opensource-browserspel.",
  shareImageAlt: "Tien zwart-gouden kolommen als een trap, met op elke kolom een dominosteen, waarvan er één verlicht is.",
  tableImageAlt: "Het competitievenster: tien kolommen met de stenen van de levels, de punten van de week en de tabel van de groep.",
  tableImageCaption: "Het competitievenster: de levels, je week en je groep."
} as const satisfies LeaguePageMessages;
