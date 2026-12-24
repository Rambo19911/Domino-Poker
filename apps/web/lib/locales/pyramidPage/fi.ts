import type { PyramidPageMessages } from "./types";

export const fi = {
  title: "Daily Pyramid: ilmainen dominopasianssi, yksi pulma päivässä",
  description: "Ilmainen dominopasianssi selaimessa. Pura 28 laatan pyramidi poistamalla pareja, joiden summa on 12. Uusi pulma päivässä kaikille ja rajattomasti harjoittelua.",
  lead: "Daily Pyramid on dominopulma yhdelle: {tiles} laattaa silmäpuoli ylöspäin {rows} rivissä, {pockets} taskua ja yksi kysymys. Kuinka vähillä taskusiirroilla pärjäät?",
  contents: "Sisällys",
  play: "Pelaa {game} -peliä",
  footer: "{game} on osa ilmaista avoimen lähdekoodin {site} -selainpeliä.",
  shareImageAlt: "Seitsemänrivinen dominolaattapyramidi pöydällä ja Daily Pyramid -tunnus.",
  tableImageAlt: "28 dominolaatan pyramidi seitsemässä rivissä, alin rivi vapaana, alla kaksi tyhjää taskua ja vieressä päivän parhaat tulokset.",
  tableImageCaption: "Pöytä: vapaat laatat ovat kirkkaita, peitossa olevat tummia, ja kaksi taskua odottaa pyramidin alla."
} as const satisfies PyramidPageMessages;
