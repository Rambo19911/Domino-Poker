import type { TreeMessages } from "./types";

export const sk = {
  treeStep1: "Sadenica",
  treeStep2: "Stromček",
  treeStep3: "Mincový strom",
  treeStep4: "Korunný strom",
  treeStep5: "Hviezdny strom",
  treePlantTitle: "Zasaďte si strom",
  treePlantText: "Zasaďte ho raz za mince. Potom vám každý deň, keď dokončíte hru, prinesie plod s mincami. Viac odohraných dní a mincí mu umožní rásť. Deň bez hry nič nestojí.",
  treeText: {
    one: "Zatiaľ {count} odohraný deň. Každý deň, keď dokončíte hru, narastie plod; posledné {keep} plody na vás počkajú.",
    few: "Zatiaľ {count} odohrané dni. Každý deň, keď dokončíte hru, narastie plod; posledné {keep} plody na vás počkajú.",
    other: "Zatiaľ {count} odohraných dní. Každý deň, keď dokončíte hru, narastie plod; posledné {keep} plody na vás počkajú."
  },
  treeCollect: "Zozbierať {coins}",
  treeNoFruit: "Zatiaľ žiadny plod. Dokončite dnes hru a jeden narastie.",
  treeCollected: "Dnes zozbierané. Ďalší plod narastie v nasledujúci odohraný deň.",
  treePerDay: "{coins} za odohraný deň",
  treePayback: {
    one: "vráti sa za {count} odohraný deň",
    few: "vráti sa za {count} odohrané dni",
    other: "vráti sa za {count} odohraných dní"
  },
  treeNeedsDays: {
    one: "potrebuje {count} deň",
    few: "potrebuje {count} dni",
    other: "potrebuje {count} dní"
  },
  treeNow: "Teraz",
  treeGrown: "Vypestované",
  treePlant: "Zasadiť za {coins}",
  treeGrow: "Vypestovať za {coins}",
  treeCoinsShort: "{have} z {price} mincí",
  treeDaysShort: {
    one: "Ešte {count} odohraný deň na vypestovanie",
    few: "Ešte {count} odohrané dni na vypestovanie",
    other: "Ešte {count} odohraných dní na vypestovanie"
  },
  treeAskPlant: {
    one: "Zasadiť strom ({name}) za {price} mincí? Pridá {coins} mincí za každý odohraný deň, takže sa vám to vráti za {count} odohraný deň. Tento krok je nevratný.",
    few: "Zasadiť strom ({name}) za {price} mincí? Pridá {coins} mincí za každý odohraný deň, takže sa vám to vráti za {count} odohrané dni. Tento krok je nevratný.",
    other: "Zasadiť strom ({name}) za {price} mincí? Pridá {coins} mincí za každý odohraný deň, takže sa vám to vráti za {count} odohraných dní. Tento krok je nevratný."
  },
  treeAskGrow: {
    one: "Vypestovať z neho {name} za {price} mincí? Pridá {coins} mincí za každý odohraný deň, takže sa vám to vráti za {count} odohraný deň. Tento krok je nevratný.",
    few: "Vypestovať z neho {name} za {price} mincí? Pridá {coins} mincí za každý odohraný deň, takže sa vám to vráti za {count} odohrané dni. Tento krok je nevratný.",
    other: "Vypestovať z neho {name} za {price} mincí? Pridá {coins} mincí za každý odohraný deň, takže sa vám to vráti za {count} odohraných dní. Tento krok je nevratný."
  },
  treeAskNo: "Teraz nie",
  treeAskYes: "Vypestovať",
  treeFull: "Váš strom už úplne vyrástol.",
  treeReset: "Nový deň o {time}",
  treeOnCard: "Dominový strom: {name}",
  treeError: "Teraz sa to nepodarilo. Skúste to znova."
} as const satisfies TreeMessages;
