import type { LeaguePageMessages } from "./types";

export const lv = {
  title: "{league} spēlē {site}: bezmaksas domino katru dienu",
  description: "Kā darbojas spēles {site} nedēļas līga: viena īsa spēle dienā, vienādi kauliņi visai grupai, desmit kauliņi kā līmeņi un balva monētās.",
  lead: "Spēles {site} nedēļas līgā tu katru dienu izspēlē {rounds} raundus pret botiem. Visi tavā grupā saņem vienādus kauliņus, tāpēc rezultātus var salīdzināt.",
  account: "Lai spēlētu līgā, ir vajadzīgs bezmaksas konts.",
  contents: "Saturs",
  coins: "Monētas ir spēles nauda. Tās nevar nopirkt vai pārdot, un ārpus spēles tām nav vērtības.",
  play: "Atvērt līgu",
  footer: "{league} ir daļa no {site} — bezmaksas atvērtā koda spēles pārlūkā.",
  shareImageAlt: "Desmit melnas un zeltainas kolonnas kā kāpnes, uz katras domino kauliņš, un viena no tām ir izgaismota.",
  tableImageAlt: "Līgas logs: desmit kolonnas ar līmeņu kauliņiem, nedēļas punkti un grupas tabula.",
  tableImageCaption: "Līgas logs: līmeņi, tava nedēļa un tava grupa."
} as const satisfies LeaguePageMessages;
