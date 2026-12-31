import type { LeaguePageMessages } from "./types";

export const sk = {
  title: "{league}: denné domino zadarmo v hre {site}",
  description: "Ako funguje týždenná liga v hre {site}: jedna krátka hra denne, rovnaké kamene pre celú skupinu, desať úrovní v podobe kameňov a výhra v minciach.",
  lead: "V týždennej lige hry {site} denne odohráte {rounds} kôl proti počítačom. Každý vo vašej skupine dostane rovnaké kamene, takže sa výsledky dajú porovnať.",
  account: "Na hranie v lige potrebujete bezplatný účet.",
  contents: "Obsah",
  coins: "Mince sú herné peniaze. Nedajú sa kúpiť ani predať a mimo hry nemajú žiadnu hodnotu.",
  play: "Otvoriť ligu",
  footer: "{league} je súčasťou bezplatnej prehliadačovej hry {site} s otvoreným zdrojovým kódom.",
  shareImageAlt: "Desať čierno-zlatých stĺpcov ako schody, na každom kameň domina, jeden z nich je rozsvietený.",
  tableImageAlt: "Okno ligy: desať stĺpcov s kameňmi úrovní, body za týždeň a tabuľka skupiny.",
  tableImageCaption: "Okno ligy: úrovne, váš týždeň a vaša skupina."
} as const satisfies LeaguePageMessages;
