import type { ClassicPageMessages } from "./types";

/** The public Classic Domino rules page's own texts, Finnish. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const fi = {
  title: "Classic Domino -säännöt — näin pelaat klassista dominoa verkossa",
  description: "Näin pelaat Classic Domino -peliä, klassista dominoa neljälle: jako, kuka aloittaa, vuorot ja ohittaminen, jumissa oleva kierros, pisteet, huoneet ja potti.",
  contents: "Sisällys",
  play: "Pelaa {game} -peliä",
  footer: "{game} on osa {site} -peliä, joka on ilmainen avoimen lähdekoodin selainpeli.",
  shareImageAlt: "Domino Poker -pöytä kesken kierroksen: neljä dominokättä vihreän pöydän ympärillä, tikki keskellä, kierroksen tulostaulu ja Domino Poker -tunnus."
} as const satisfies ClassicPageMessages;
