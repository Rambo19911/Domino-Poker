import type { PyramidPageMessages } from "./types";

export const sk = {
  title: "Daily Pyramid: Dominový solitér zadarmo, jeden hlavolam denne",
  description: "Online dominový solitér zadarmo v prehliadači. Rozoberte pyramídu z 28 kameňov po dvojiciach so súčtom 12. Nový hlavolam denne pre všetkých a nekonečný tréning.",
  lead: "Daily Pyramid je dominový hlavolam pre jedného: {tiles} kameňov okami nahor v {rows} radoch, {pockets} vrecká a jedna otázka. Koľko najmenej odložení vám stačí?",
  contents: "Obsah",
  play: "Hrať {game}",
  footer: "{game} je súčasťou bezplatnej open-source prehliadačovej hry {site}.",
  shareImageAlt: "Pyramída z dominových kameňov v siedmich radoch na stole a emblém Daily Pyramid.",
  tableImageAlt: "Pyramída z 28 dominových kameňov v siedmich radoch s voľným spodným radom; pod ňou sú dve prázdne vrecká a vedľa nej najlepšie výsledky dňa.",
  tableImageCaption: "Stôl: voľné kamene sú svetlé, zakryté sú tmavé a dve vrecká čakajú pod pyramídou."
} as const satisfies PyramidPageMessages;
