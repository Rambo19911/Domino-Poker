import type { PyramidPageMessages } from "./types";

export const hu = {
  title: "Daily Pyramid: ingyenes dominópasziánsz, napi egy fejtörő",
  description: "Ingyenes online dominópasziánsz a böngésződben. Bontsd le a 28 köves piramist 12-t adó párokkal. Napi egy új fejtörő mindenkinek és korlátlan gyakorlás.",
  lead: "A Daily Pyramid egyszemélyes dominófejtörő: {tiles} felfedett kő {rows} sorban, {pockets} zseb és egyetlen kérdés. Legkevesebb hány félretevéssel oldod meg?",
  contents: "Tartalom",
  play: "{game} indítása",
  footer: "A {game} a {site} része, amely egy ingyenes, nyílt forráskódú böngészős játék.",
  shareImageAlt: "Dominókövekből álló, hétsoros piramis az asztalon, valamint a Daily Pyramid emblémája.",
  tableImageAlt: "28 dominókőből álló, hétsoros piramis szabad alsó sorral, alatta két üres zsebbel, mellette pedig a nap legjobb eredményeivel.",
  tableImageCaption: "Az asztal: a szabad kövek világosak, a takarásban lévők sötétek, a két zseb pedig a piramis alatt vár."
} as const satisfies PyramidPageMessages;
