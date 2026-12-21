import type { ClassicPageMessages } from "./types";

/** The public Classic Domino rules page's own texts, Finnish. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const fi = {
  title: "Classic Domino -säännöt — näin pelaat klassista dominoa verkossa",
  description: "Näin pelaat Classic Domino -peliä, klassista dominoa neljälle: jako, kuka aloittaa, vuorot ja ohittaminen, jumissa oleva kierros, pisteet, huoneet ja potti.",
  lead: "Classic Domino: sovita laatat rivin avoimiin päihin, pääse ensimmäisenä eroon kaikista laatoistasi ja pelaa valitsemaasi pistemäärään, väliltä {min}–{max}, botteja tai oikeita pelaajia vastaan.",
  contents: "Sisällys",
  play: "Pelaa {game} -peliä",
  footer: "{game} on osa {site} -peliä, joka on ilmainen avoimen lähdekoodin selainpeli.",
  shareImageAlt: "Classic Domino -pöytä kesken kierroksen: laattarivi keskellä, pelaajan käsi alareunassa, pistetaulu avoimine päineen ja Classic Domino -tunnus.",
  tableImageAlt: "Classic Domino -pöytä kolmea bottia vastaan: kuusi laattaa rivissä keskellä, pelaajan käsi alareunassa pelattavat laatat korostettuina ja pistetaulu, joka näyttää avoimet päät.",
  tableImageCaption: "Pöytä: rivi kasvaa molemmista päistään, ja pistetaulu näyttää, mitä numeroita voi pelata seuraavaksi."
} as const satisfies ClassicPageMessages;
