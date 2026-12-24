import type { FivesPageMessages } from "./types";

export const hu = {
  title: "All Fives dominó szabályok — Hogyan kell online játszani",
  description: "Hogyan kell online All Fives dominót játszani: nyitott végek, keresztkő, pontok az öt többszöröseiért, az utolsó kő lerakása, elakadt körök és a játszma vége.",
  lead: "All Fives: illeszd a köveket a nyitott végekhez, szerezz pontot, amikor az összegük öt többszöröse, és játssz a választott pontszámig, {min}-től {max}-ig, gépek vagy valódi játékosok ellen.",
  contents: "Tartalom",
  play: "Játék: {game}",
  footer: "A(z) {game} az ingyenes, nyílt forráskódú {site} böngészős játék része.",
  shareImageAlt: "All Fives asztal kör közben: kereszt alakban lerakott kövek, a nyitott végeken egy-egy számmal, alul a játékos kezében lévő kövek, valamint az All Fives embléma.",
  tableImageAlt: "All Fives asztal három gép ellen: a keresztkőtől négy irányba lerakott kövek, a nyitott végeken egy-egy szám, az összegük a kézben lévő kövek felett, jobb oldalon pedig mind a négy játékos pontszáma.",
  tableImageCaption: "Az asztal: a végeken látható számok mutatják, mennyi most egy-egy vég értéke, az összegük pedig eldönti, hogy a következő kő ér-e pontot."
} as const satisfies FivesPageMessages;
