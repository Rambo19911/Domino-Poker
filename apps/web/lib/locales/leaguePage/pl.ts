import type { LeaguePageMessages } from "./types";

export const pl = {
  title: "{league} w {site}: darmowa codzienna gra w domino",
  description: "Jak działa liga tygodniowa w {site}: jedna krótka gra dziennie, te same kostki dla całej grupy, dziesięć kostek jako poziomy i nagroda w monetach.",
  lead: "W lidze tygodniowej {site} rozgrywasz {rounds} rund dziennie przeciwko botom. Wszyscy w Twojej grupie dostają te same kostki, więc można porównać wyniki.",
  account: "Aby grać w lidze, potrzebujesz darmowego konta.",
  contents: "Spis treści",
  coins: "Monety to wyłącznie wirtualna waluta. Nie można ich kupić ani sprzedać i nie mają żadnej wartości poza grą.",
  play: "Otwórz ligę",
  footer: "{league} jest częścią {site}, darmowej gry przeglądarkowej o otwartym kodzie źródłowym.",
  shareImageAlt: "Dziesięć czarno-złotych kolumn ułożonych jak schody, na każdej kostka domina, jedna z nich podświetlona.",
  tableImageAlt: "Okno ligi: dziesięć kolumn z kostkami poziomów, punkty z tygodnia i tabela grupy.",
  tableImageCaption: "Okno ligi: poziomy, Twój tydzień i Twoja grupa."
} as const satisfies LeaguePageMessages;
