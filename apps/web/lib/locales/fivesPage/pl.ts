import type { FivesPageMessages } from "./types";

export const pl = {
  title: "Zasady gry w domino All Fives — jak grać online",
  description: "Jak grać w domino All Fives online — zasady: otwarte końce, krzyżak, punkty za wielokrotności piątki, wyłożenie ostatniej kostki, blokada i koniec meczu.",
  lead: "All Fives: dokładaj kostki do otwartych końców, zdobywaj punkty, gdy ich suma jest wielokrotnością piątki, i graj do wybranej liczby punktów (od {min} do {max}) z botami lub prawdziwymi graczami.",
  contents: "Spis treści",
  play: "Zagraj w {game}",
  footer: "{game} jest częścią {site} — darmowej gry przeglądarkowej o otwartym kodzie źródłowym.",
  shareImageAlt: "Stół All Fives w trakcie rundy: kostki ułożone w krzyż z liczbą przy każdym otwartym końcu, ręka gracza u dołu i emblemat All Fives.",
  tableImageAlt: "Stół All Fives w grze z trzema botami: kostki ułożone od krzyżaka w czterech kierunkach, liczba przy każdym otwartym końcu, ich suma nad ręką gracza i punkty wszystkich czterech graczy po prawej.",
  tableImageCaption: "Stół: liczba przy każdym końcu to jego aktualna wartość, a suma decyduje, czy następna kostka da punkty."
} as const satisfies FivesPageMessages;
