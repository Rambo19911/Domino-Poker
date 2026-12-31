import type { TeamsPageMessages } from "./types";

export const hu = {
  title: "Teams a {site}ben: egy kassza, egy kristály, közös bónuszok",
  description: "Hogyan működnek a csapatok a {site}ben, egy ingyenes online böngészős dominójátékban: csapat létrehozása, közös kassza, fejlődő kristály és bónuszok.",
  lead: "A {site}ben legfeljebb {members} játékos alkothat csapatot. Közös érmekasszájuk és kristályuk van, amely fejlődik és mindannyiuknak bónuszokat old fel.",
  contents: "Tartalom",
  coins: "Az érmék játékpénzek. Nem vásárolhatók meg, nem adhatók el, és a játékon kívül nincs értékük.",
  play: "Teams megnyitása",
  footer: "A Teams a {site} része, amely egy ingyenes, nyílt forráskódú böngészős játék.",
  crestImageAlt: "Tíz dominókő félkörben egy csapat címere körül: arany bagoly zöld pajzson.",
  bankImageAlt: "Nyitott széf tele aranyérmékkel, és további érmék szétszóródva egy fekete márványasztalon.",
  crystalImageAlt: "Nagy lila kristály aranykoronával, körülötte kisebb kék és zöld kristályokkal, fekete márványtalapzaton.",
  bonusesImageAlt: "Dominókő egy kerek fekete márványasztalon: lila, kék és zöld kristályok robbannak szét körülötte.",
  rankImageAlt: "Fekete márványdobogó három csapat címerével: a legfelső fokon arany bagoly tíz dominókőből álló ív alatt, balra oroszlán, jobbra pedig sárkány.",
  shareImageAlt: "Nagy lila kristály aranykoronával fekete márványtalapzaton, körülötte a tíz bónuszának kis képeivel.",
  tableImageAlt: "A Teams képernyője: bal oldalon a kassza, a kérelmek és a tagok, középen a kristály a tíz bónuszával, jobb oldalon pedig a csapatcsevegés.",
  tableImageCaption: "A Teams képernyője: kassza és tagok, a kristály és a csevegés."
} as const satisfies TeamsPageMessages;
