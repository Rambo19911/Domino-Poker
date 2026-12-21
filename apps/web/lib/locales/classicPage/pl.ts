import type { ClassicPageMessages } from "./types";

/** The public Classic Domino rules page's own texts, Polish. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const pl = {
  title: "Zasady Classic Domino — jak grać w klasyczne domino online",
  description: "Jak grać w Classic Domino, klasyczne domino dla czterech graczy: rozdanie, kto zaczyna, ruchy i pasowanie, zablokowana runda, punkty, otwarte pokoje i pula.",
  lead: "Classic Domino: dokładaj kostki do wolnych końców rzędu, jako pierwszy pozbądź się wszystkich kostek i graj do wybranej liczby punktów, od {min} do {max}, przeciwko botom lub prawdziwym graczom.",
  contents: "Spis treści",
  play: "Zagraj w {game}",
  footer: "{game} jest częścią {site} — darmowej gry przeglądarkowej o otwartym kodzie źródłowym.",
  shareImageAlt: "Stół Classic Domino w trakcie rundy: rząd kostek na środku, ręka gracza na dole, tablica wyników z wolnymi końcami i emblemat Classic Domino.",
  tableImageAlt: "Stół Classic Domino przeciwko trzem botom: sześć kostek w rzędzie na środku, ręka gracza na dole z podświetlonymi kostkami, które można zagrać, oraz tablica wyników pokazująca wolne końce.",
  tableImageCaption: "Stół: rząd rośnie z obu końców, a tablica wyników pokazuje, które liczby można zagrać w następnej kolejności."
} as const satisfies ClassicPageMessages;
