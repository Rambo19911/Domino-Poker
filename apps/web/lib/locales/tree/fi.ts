import type { TreeMessages } from "./types";

export const fi = {
  treeStep1: "Taimi",
  treeStep2: "Nuori puu",
  treeStep3: "Kolikkopuu",
  treeStep4: "Kruunupuu",
  treeStep5: "Tähtipuu",
  treePlantTitle: "Istuta puusi",
  treePlantText: "Istuta se kerran kolikoilla. Sen jälkeen jokaisena päivänä, jona pelaat pelin loppuun, se antaa hedelmän, jossa on kolikoita. Kun pelipäiviä ja kolikoita kertyy lisää, puu voi kasvaa. Päivä ilman peliä ei maksa mitään.",
  treeText: {
    one: "{count} pelipäivä tähän mennessä. Puuhun kasvaa hedelmä jokaisena päivänä, jona pelaat pelin loppuun; viimeiset {keep} odottavat sinua.",
    other: "{count} pelipäivää tähän mennessä. Puuhun kasvaa hedelmä jokaisena päivänä, jona pelaat pelin loppuun; viimeiset {keep} odottavat sinua."
  },
  treeCollect: "Kerää {coins}",
  treeNoFruit: "Nyt ei ole hedelmiä. Pelaa tänään peli loppuun, niin puuhun kasvaa uusi.",
  treeCollected: "Kerätty tänään. Seuraava hedelmä kasvaa seuraavana pelipäivänäsi.",
  treePerDay: "{coins} / pelipäivä",
  treePayback: {
    one: "maksaa itsensä takaisin {count} pelipäivässä",
    other: "maksaa itsensä takaisin {count} pelipäivässä"
  },
  treeNeedsDays: {
    one: "vaatii {count} päivän",
    other: "vaatii {count} päivää"
  },
  treeNow: "Nykyinen",
  treeGrown: "Kasvatettu",
  treePlant: "Istuta hintaan {coins}",
  treeGrow: "Kasvata hintaan {coins}",
  treeCoinsShort: "{have} / {price} kolikkoa",
  treeDaysShort: {
    one: "Vielä {count} pelipäivä kasvuun",
    other: "Vielä {count} pelipäivää kasvuun"
  },
  treeAskPlant: {
    one: "Istutetaanko {name} hintaan {price} kolikkoa? Se tuo {coins} kolikkoa lisää joka pelipäivä, joten se maksaa itsensä takaisin {count} pelipäivässä. Tätä ei voi perua.",
    other: "Istutetaanko {name} hintaan {price} kolikkoa? Se tuo {coins} kolikkoa lisää joka pelipäivä, joten se maksaa itsensä takaisin {count} pelipäivässä. Tätä ei voi perua."
  },
  treeAskGrow: {
    one: "Kasvatetaanko siitä {name} hintaan {price} kolikkoa? Se tuo {coins} kolikkoa lisää joka pelipäivä, joten se maksaa itsensä takaisin {count} pelipäivässä. Tätä ei voi perua.",
    other: "Kasvatetaanko siitä {name} hintaan {price} kolikkoa? Se tuo {coins} kolikkoa lisää joka pelipäivä, joten se maksaa itsensä takaisin {count} pelipäivässä. Tätä ei voi perua."
  },
  treeAskNo: "Ei nyt",
  treeAskYes: "Kasvata",
  treeFull: "Puusi on täysikasvuinen.",
  treeReset: "Uuteen päivään: {time}",
  treeOnCard: "Dominopuu: {name}",
  treeError: "Ei onnistunut juuri nyt. Yritä uudelleen."
} as const satisfies TreeMessages;
