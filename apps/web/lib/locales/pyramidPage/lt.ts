import type { PyramidPageMessages } from "./types";

export const lt = {
  title: "Daily Pyramid: nemokamas domino pasjansas, galvosūkis kasdien",
  description: "Nemokamas domino pasjansas naršyklėje. Išardykite 28 kauliukų piramidę poromis, kurių suma – 12. Kasdien naujas galvosūkis visiems ir neribotos treniruotės.",
  lead: "Daily Pyramid – domino galvosūkis vienam žaidėjui: {tiles} atversti kauliukai {rows} eilėse, {pockets} kišenės ir vienas klausimas. Kiek mažiausiai kartų jums prireiks atidėti kauliuką?",
  contents: "Turinys",
  play: "Žaisti {game}",
  footer: "{game} yra nemokamo atvirojo kodo naršyklinio žaidimo {site} dalis.",
  shareImageAlt: "Septynių eilių domino kauliukų piramidė ant stalo ir Daily Pyramid emblema.",
  tableImageAlt: "Septynių eilių piramidė iš 28 domino kauliukų su laisva apatine eile, po ja – dvi tuščios kišenės, o šalia – geriausi dienos rezultatai.",
  tableImageCaption: "Stalas: laisvi kauliukai šviesūs, uždengti – tamsūs, o po piramide laukia dvi kišenės."
} as const satisfies PyramidPageMessages;
