import type { PyramidPageMessages } from "./types";

export const sv = {
  title: "Daily Pyramid: Gratis dominopatiens – ett pussel om dagen",
  description: "Gratis dominopatiens online i webbläsaren. Lös en pyramid av 28 brickor – ta bort par med summan 12. Ett nytt pussel om dagen för alla och obegränsad övning.",
  lead: "Daily Pyramid är ett dominopussel för en spelare: {tiles} uppvända brickor i {rows} rader, {pockets} fickor och en enda fråga. Hur få fickdrag behöver du?",
  contents: "Innehåll",
  play: "Spela {game}",
  footer: "{game} är en del av {site}, ett gratis webbläsarspel med öppen källkod.",
  shareImageAlt: "En pyramid av dominobrickor i sju rader på bordet och Daily Pyramid-emblemet.",
  tableImageAlt: "En pyramid av 28 dominobrickor i sju rader, där den nedersta raden är fri, med två tomma fickor nedanför och dagens bästa resultat bredvid.",
  tableImageCaption: "Bordet: fria brickor är ljusa, täckta är mörka och de två fickorna väntar under pyramiden."
} as const satisfies PyramidPageMessages;
