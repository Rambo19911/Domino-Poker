import type { TreeMessages } from "./types";

export const cs = {
  treeStep1: "Semenáček",
  treeStep2: "Stromek",
  treeStep3: "Mincovní strom",
  treeStep4: "Korunní strom",
  treeStep5: "Hvězdný strom",
  treePlantTitle: "Zasaďte si strom",
  treePlantText: "Zasaďte ho jednou za mince. Pak vám každý den, kdy dokončíte hru, přinese plod s mincemi. Více odehraných dní a více mincí mu umožní růst. Den bez hry nic nestojí.",
  treeText: {
    one: "Zatím {count} odehraný den. Každý den, kdy dokončíte hru, vyroste plod; poslední {keep} na vás počkají.",
    few: "Zatím {count} odehrané dny. Každý den, kdy dokončíte hru, vyroste plod; poslední {keep} na vás počkají.",
    other: "Zatím {count} odehraných dní. Každý den, kdy dokončíte hru, vyroste plod; poslední {keep} na vás počkají."
  },
  treeCollect: "Sklidit {coins}",
  treeNoFruit: "Teď tu není žádný plod. Dokončete dnes hru a jeden vyroste.",
  treeCollected: "Dnes sklizeno. Další plod vyroste příští odehraný den.",
  treePerDay: "{coins} za odehraný den",
  treePayback: {
    one: "vrátí se za {count} odehraný den",
    few: "vrátí se za {count} odehrané dny",
    other: "vrátí se za {count} odehraných dní"
  },
  treeNeedsDays: {
    one: "potřebuje {count} den",
    few: "potřebuje {count} dny",
    other: "potřebuje {count} dní"
  },
  treeNow: "Nyní",
  treeGrown: "Vypěstováno",
  treePlant: "Zasadit za {coins}",
  treeGrow: "Vypěstovat za {coins}",
  treeCoinsShort: "{have} z {price} mincí",
  treeDaysShort: {
    one: "Ještě {count} odehraný den k růstu",
    few: "Ještě {count} odehrané dny k růstu",
    other: "Ještě {count} odehraných dní k růstu"
  },
  treeAskPlant: {
    one: "Zasadit {name} za {price} mincí? Přidá {coins} mincí za každý odehraný den, takže se vrátí za {count} odehraný den. Tuto akci nelze vzít zpět.",
    few: "Zasadit {name} za {price} mincí? Přidá {coins} mincí za každý odehraný den, takže se vrátí za {count} odehrané dny. Tuto akci nelze vzít zpět.",
    other: "Zasadit {name} za {price} mincí? Přidá {coins} mincí za každý odehraný den, takže se vrátí za {count} odehraných dní. Tuto akci nelze vzít zpět."
  },
  treeAskGrow: {
    one: "Vypěstovat {name} za {price} mincí? Přidá {coins} mincí za každý odehraný den, takže se vrátí za {count} odehraný den. Tuto akci nelze vzít zpět.",
    few: "Vypěstovat {name} za {price} mincí? Přidá {coins} mincí za každý odehraný den, takže se vrátí za {count} odehrané dny. Tuto akci nelze vzít zpět.",
    other: "Vypěstovat {name} za {price} mincí? Přidá {coins} mincí za každý odehraný den, takže se vrátí za {count} odehraných dní. Tuto akci nelze vzít zpět."
  },
  treeAskNo: "Teď ne",
  treeAskYes: "Vypěstovat",
  treeFull: "Váš strom je plně vzrostlý.",
  treeReset: "Nový den za {time}",
  treeOnCard: "Dominový strom: {name}",
  treeError: "Teď se to nepodařilo. Zkuste to znovu."
} as const satisfies TreeMessages;
