import type { FivesPageMessages } from "./types";

export const sk = {
  title: "Pravidlá hry domino All Fives — ako hrať online",
  description: "Ako hrať domino All Fives online: otvorené konce, kríž, body za násobky piatich, zahratie posledného kameňa, zablokované kolá a koniec zápasu.",
  lead: "All Fives: prikladajte k otvoreným koncom, získavajte body vždy, keď je ich súčet násobkom piatich, a hrajte do zvoleného počtu bodov od {min} do {max} proti počítačom alebo skutočným hráčom.",
  contents: "Obsah",
  play: "Hrať {game}",
  footer: "{game} je súčasťou bezplatnej prehliadačovej hry {site} s otvoreným zdrojovým kódom.",
  shareImageAlt: "Stôl All Fives uprostred kola: kamene uložené do kríža s číslom pri každom otvorenom konci, kamene hráča v spodnej časti a znak All Fives.",
  tableImageAlt: "Stôl All Fives v hre proti trom počítačom: kamene uložené od kríža do štyroch smerov, číslo pri každom otvorenom konci, ich súčet nad kameňmi v ruke a body všetkých štyroch hráčov vpravo.",
  tableImageCaption: "Stôl: číslo pri každom konci ukazuje jeho aktuálnu hodnotu a súčet rozhoduje, či ďalší kameň prinesie body."
} as const satisfies FivesPageMessages;
