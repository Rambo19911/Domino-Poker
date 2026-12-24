import type { PyramidPageMessages } from "./types";

export const nl = {
  title: "Daily Pyramid: gratis domino-solitaire, één puzzel per dag",
  description: "Gratis domino-solitaire in je browser. Speel een piramide van 28 stenen leeg in paren van samen 12. Elke dag één puzzel voor iedereen en eindeloos oefenen.",
  lead: "Daily Pyramid is een dominopuzzel voor één speler: {tiles} stenen open in {rows} rijen, {pockets} vakjes en één vraag. Hoe weinig stenen hoef je opzij te leggen?",
  contents: "Inhoud",
  play: "Speel {game}",
  footer: "{game} is onderdeel van {site}, een gratis opensource-browserspel.",
  shareImageAlt: "Een piramide van dominostenen in zeven rijen op tafel, met het embleem van Daily Pyramid.",
  tableImageAlt: "Een piramide van 28 dominostenen in zeven rijen, met de onderste rij vrij, twee lege vakjes eronder en de beste resultaten van de dag ernaast.",
  tableImageCaption: "De tafel: vrije stenen zijn licht, bedekte stenen zijn donker en de twee vakjes liggen klaar onder de piramide."
} as const satisfies PyramidPageMessages;
