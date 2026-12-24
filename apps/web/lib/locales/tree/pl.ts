import type { TreeMessages } from "./types";

export const pl = {
  treeStep1: "Sadzonka",
  treeStep2: "Młode drzewko",
  treeStep3: "Drzewo monet",
  treeStep4: "Drzewo koron",
  treeStep5: "Drzewo gwiazd",
  treePlantTitle: "Posadź swoje drzewo",
  treePlantText: "Posadź je raz za monety. Potem każdego dnia, gdy ukończysz grę, daje owoc z monetami. Więcej dni gry i więcej monet pozwala mu rosnąć. Dzień bez gry nic nie kosztuje.",
  treeText: {
    one: "Dotąd {count} dzień gry. Każdego dnia, gdy ukończysz grę, wyrasta owoc; ostatnie {keep} czekają na Ciebie.",
    few: "Dotąd {count} dni gry. Każdego dnia, gdy ukończysz grę, wyrasta owoc; ostatnie {keep} czekają na Ciebie.",
    many: "Dotąd {count} dni gry. Każdego dnia, gdy ukończysz grę, wyrasta owoc; ostatnie {keep} czekają na Ciebie.",
    other: "Dotąd {count} dni gry. Każdego dnia, gdy ukończysz grę, wyrasta owoc; ostatnie {keep} czekają na Ciebie."
  },
  treeCollect: "Zbierz {coins}",
  treeNoFruit: "Na razie brak owoców. Ukończ dziś grę, a wyrośnie nowy.",
  treeCollected: "Zebrano dziś. Następny owoc wyrośnie w kolejny dzień gry.",
  treePerDay: "{coins} za dzień gry",
  treePayback: {
    one: "zwraca się po {count} dniu gry",
    few: "zwraca się po {count} dniach gry",
    many: "zwraca się po {count} dniach gry",
    other: "zwraca się po {count} dniach gry"
  },
  treeNeedsDays: {
    one: "wymaga {count} dnia",
    few: "wymaga {count} dni",
    many: "wymaga {count} dni",
    other: "wymaga {count} dni"
  },
  treeNow: "Teraz",
  treeGrown: "Za Tobą",
  treePlant: "Posadź za {coins}",
  treeGrow: "Rozwiń za {coins}",
  treeCoinsShort: "{have} z {price} monet",
  treeDaysShort: {
    one: "Jeszcze {count} dzień gry, by urosło",
    few: "Jeszcze {count} dni gry, by urosło",
    many: "Jeszcze {count} dni gry, by urosło",
    other: "Jeszcze {count} dni gry, by urosło"
  },
  treeAskPlant: {
    one: "Posadzić drzewo ({name}) za {price} monet? Dodaje {coins} monet do nagrody za każdy dzień gry, więc zwraca się po {count} dniu gry. Nie można tego cofnąć.",
    few: "Posadzić drzewo ({name}) za {price} monet? Dodaje {coins} monet do nagrody za każdy dzień gry, więc zwraca się po {count} dniach gry. Nie można tego cofnąć.",
    many: "Posadzić drzewo ({name}) za {price} monet? Dodaje {coins} monet do nagrody za każdy dzień gry, więc zwraca się po {count} dniach gry. Nie można tego cofnąć.",
    other: "Posadzić drzewo ({name}) za {price} monet? Dodaje {coins} monet do nagrody za każdy dzień gry, więc zwraca się po {count} dniach gry. Nie można tego cofnąć."
  },
  treeAskGrow: {
    one: "Rozwinąć drzewo do etapu „{name}” za {price} monet? Dodaje {coins} monet do nagrody za każdy dzień gry, więc zwraca się po {count} dniu gry. Nie można tego cofnąć.",
    few: "Rozwinąć drzewo do etapu „{name}” za {price} monet? Dodaje {coins} monet do nagrody za każdy dzień gry, więc zwraca się po {count} dniach gry. Nie można tego cofnąć.",
    many: "Rozwinąć drzewo do etapu „{name}” za {price} monet? Dodaje {coins} monet do nagrody za każdy dzień gry, więc zwraca się po {count} dniach gry. Nie można tego cofnąć.",
    other: "Rozwinąć drzewo do etapu „{name}” za {price} monet? Dodaje {coins} monet do nagrody za każdy dzień gry, więc zwraca się po {count} dniach gry. Nie można tego cofnąć."
  },
  treeAskNo: "Nie teraz",
  treeAskYes: "Rozwiń",
  treeFull: "Twoje drzewo jest w pełni wyrośnięte.",
  treeReset: "Nowy dzień za {time}",
  treeOnCard: "Drzewo domino: {name}",
  treeError: "Nie udało się tego teraz zrobić. Spróbuj ponownie."
} as const satisfies TreeMessages;
