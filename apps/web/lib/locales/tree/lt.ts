import type { TreeMessages } from "./types";

export const lt = {
  treeStep1: "Daigas",
  treeStep2: "Medelis",
  treeStep3: "Monetų medis",
  treeStep4: "Karūnų medis",
  treeStep5: "Žvaigždžių medis",
  treePlantTitle: "Pasodinkite savo medį",
  treePlantText: "Pasodinkite jį vieną kartą už monetas. Po to kiekvieną dieną, kai užbaigiate partiją, ant jo užauga vaisius su monetomis. Sukaupę daugiau žaidimo dienų ir monetų, galėsite jį užauginti. Diena be žaidimo nieko nekainuoja.",
  treeText: {
    one: "Iki šiol – {count} žaidimo diena. Kiekvieną dieną, kai užbaigiate partiją, užauga vaisius; paskutiniai {keep} jūsų laukia.",
    few: "Iki šiol – {count} žaidimo dienos. Kiekvieną dieną, kai užbaigiate partiją, užauga vaisius; paskutiniai {keep} jūsų laukia.",
    other: "Iki šiol – {count} žaidimo dienų. Kiekvieną dieną, kai užbaigiate partiją, užauga vaisius; paskutiniai {keep} jūsų laukia."
  },
  treeCollect: "Atsiimti {coins}",
  treeNoFruit: "Dabar vaisių nėra. Šiandien užbaikite partiją ir užaugs vaisius.",
  treeCollected: "Šiandien jau atsiimta. Kitas vaisius užaugs kitą žaidimo dieną.",
  treePerDay: "{coins} už žaidimo dieną",
  treePayback: {
    one: "atsiperka per {count} žaidimo dieną",
    few: "atsiperka per {count} žaidimo dienas",
    other: "atsiperka per {count} žaidimo dienų"
  },
  treeNeedsDays: {
    one: "reikia {count} dienos",
    few: "reikia {count} dienų",
    other: "reikia {count} dienų"
  },
  treeNow: "Dabar",
  treeGrown: "Užauginta",
  treePlant: "Pasodinti už {coins}",
  treeGrow: "Užauginti už {coins}",
  treeCoinsShort: "{have} iš {price} monetų",
  treeDaysShort: {
    one: "Užauginti reikia dar {count} žaidimo dienos",
    few: "Užauginti reikia dar {count} žaidimo dienų",
    other: "Užauginti reikia dar {count} žaidimo dienų"
  },
  treeAskPlant: {
    one: "Pasodinti medį „{name}“ už {price} monetų? Kiekvieną žaidimo dieną gausite papildomai {coins} monetų, todėl tai atsipirks per {count} žaidimo dieną. Šio veiksmo atšaukti negalima.",
    few: "Pasodinti medį „{name}“ už {price} monetų? Kiekvieną žaidimo dieną gausite papildomai {coins} monetų, todėl tai atsipirks per {count} žaidimo dienas. Šio veiksmo atšaukti negalima.",
    other: "Pasodinti medį „{name}“ už {price} monetų? Kiekvieną žaidimo dieną gausite papildomai {coins} monetų, todėl tai atsipirks per {count} žaidimo dienų. Šio veiksmo atšaukti negalima."
  },
  treeAskGrow: {
    one: "Užauginti iki pakopos „{name}“ už {price} monetų? Kiekvieną žaidimo dieną gausite papildomai {coins} monetų, todėl tai atsipirks per {count} žaidimo dieną. Šio veiksmo atšaukti negalima.",
    few: "Užauginti iki pakopos „{name}“ už {price} monetų? Kiekvieną žaidimo dieną gausite papildomai {coins} monetų, todėl tai atsipirks per {count} žaidimo dienas. Šio veiksmo atšaukti negalima.",
    other: "Užauginti iki pakopos „{name}“ už {price} monetų? Kiekvieną žaidimo dieną gausite papildomai {coins} monetų, todėl tai atsipirks per {count} žaidimo dienų. Šio veiksmo atšaukti negalima."
  },
  treeAskNo: "Ne dabar",
  treeAskYes: "Užauginti",
  treeFull: "Jūsų medis visiškai užaugo.",
  treeReset: "Nauja diena po {time}",
  treeOnCard: "Domino medis: {name}",
  treeError: "Šiuo metu to padaryti nepavyko. Bandykite dar kartą."
} as const satisfies TreeMessages;
