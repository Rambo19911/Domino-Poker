import type { FivesPageMessages } from "./types";

export const fi = {
  title: "All Fives -dominon säännöt – Näin pelaat verkossa",
  description: "Näin pelaat All Fivesia verkossa: avoimet päät, risteystupla, pisteet viiden kerrannaisista, laatoista eroon pääseminen, jumiin jääminen ja pelin päättyminen.",
  lead: "All Fives: sovita laattoja avoimiin päihin, kerää pisteitä aina, kun niiden summa on viidellä jaollinen, ja pelaa valitsemaasi pistemäärään asti ({min}–{max} pistettä) botteja tai oikeita pelaajia vastaan.",
  contents: "Sisällys",
  play: "Pelaa {game} -peliä",
  footer: "{game} on osa ilmaista avoimen lähdekoodin {site} -selainpeliä.",
  shareImageAlt: "All Fives -pöytä kesken kierroksen: ristin muotoon asetetut laatat, luku jokaisessa avoimessa päässä, pelaajan käsi alareunassa ja All Fives -tunnus.",
  tableImageAlt: "All Fives -pöytä kolmea bottia vastaan: risteystuplasta neljään suuntaan asetetut laatat, luku jokaisessa avoimessa päässä, niiden summa käden yläpuolella ja kaikkien neljän pelaajan pisteet oikealla.",
  tableImageCaption: "Pöytä: kunkin pään luku kertoo sen tämänhetkisen arvon, ja summa ratkaisee, tuoko seuraava laatta pisteitä."
} as const satisfies FivesPageMessages;
