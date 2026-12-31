import type { LeaguePageMessages } from "./types";

export const hu = {
  title: "{league}: ingyenes napi dominójáték – {site}",
  description: "Így működik a {site} heti ligája: napi egy rövid játszma, ugyanazok a kövek az egész csoportnak, tíz szint egy-egy dominókővel és érmenyeremény.",
  lead: "A {site} heti ligájában naponta {rounds} kört játszol gépek ellen. A csoportodban mindenki ugyanazokat a köveket kapja, így az eredmények összehasonlíthatók.",
  account: "A ligában való játékhoz ingyenes fiókra van szükséged.",
  contents: "Tartalom",
  coins: "Az érmék játékpénzek. Nem vásárolhatók meg, nem adhatók el, és a játékon kívül nincs értékük.",
  play: "Liga megnyitása",
  footer: "A {league} a {site} része, amely egy ingyenes, nyílt forráskódú böngészős játék.",
  shareImageAlt: "Tíz lépcsőzetes fekete-arany oszlop, mindegyiken egy dominókővel, közülük az egyik megvilágítva.",
  tableImageAlt: "A liga ablaka: tíz oszlop a szintek köveivel, a heti pontok és a csoport táblázata.",
  tableImageCaption: "A liga ablaka: a szintek, a heted és a csoportod."
} as const satisfies LeaguePageMessages;
