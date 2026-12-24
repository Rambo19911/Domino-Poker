import type { PyramidPageMessages } from "./types";

export const pl = {
  title: "Daily Pyramid: darmowy pasjans domino online — łamigłówka dnia",
  description: "Darmowy pasjans domino w przeglądarce. Zdejmij 28 kostek z piramidy parami o sumie 12. Jedna nowa łamigłówka dziennie dla wszystkich i trening bez limitu.",
  lead: "Daily Pyramid to jednoosobowa łamigłówka domino: {tiles} odkrytych kostek w {rows} rzędach, {pockets} kieszenie i jedno pytanie. Jak mało odłożeń Ci wystarczy?",
  contents: "Spis treści",
  play: "Zagraj w {game}",
  footer: "{game} jest częścią {site}, darmowej gry przeglądarkowej o otwartym kodzie.",
  shareImageAlt: "Piramida z kostek domina w siedmiu rzędach na stole i emblemat Daily Pyramid.",
  tableImageAlt: "Piramida z 28 kostek domina w siedmiu rzędach — dolny rząd jest wolny, pod nią dwie puste kieszenie, a obok najlepsze wyniki dnia.",
  tableImageCaption: "Stół: wolne kostki są jasne, przykryte są ciemne, a pod piramidą czekają dwie kieszenie."
} as const satisfies PyramidPageMessages;
