import type { TreeMessages } from "./types";

export const nl = {
  treeStep1: "Zaailing",
  treeStep2: "Boompje",
  treeStep3: "Muntenboom",
  treeStep4: "Kronenboom",
  treeStep5: "Sterrenboom",
  treePlantTitle: "Plant je boom",
  treePlantText: "Plant hem één keer voor munten. Daarna geeft hij elke dag waarop je een potje uitspeelt een vrucht met munten. Meer speeldagen en meer munten laten hem groeien. Een dag zonder potje kost niets.",
  treeText: {
    one: "{count} speeldag tot nu toe. Elke dag waarop je een potje uitspeelt groeit er een vrucht; de laatste {keep} wachten op je.",
    other: "{count} speeldagen tot nu toe. Elke dag waarop je een potje uitspeelt groeit er een vrucht; de laatste {keep} wachten op je."
  },
  treeCollect: "{coins} ophalen",
  treeNoFruit: "Nu geen vrucht. Speel vandaag een potje uit, dan groeit er een.",
  treeCollected: "Vandaag opgehaald. De volgende vrucht groeit op je volgende speeldag.",
  treePerDay: "{coins} per speeldag",
  treePayback: {
    one: "terugverdiend in {count} speeldag",
    other: "terugverdiend in {count} speeldagen"
  },
  treeNeedsDays: {
    one: "{count} dag nodig",
    other: "{count} dagen nodig"
  },
  treeNow: "Nu",
  treeGrown: "Gegroeid",
  treePlant: "Planten voor {coins}",
  treeGrow: "Laten groeien voor {coins}",
  treeCoinsShort: "{have} van {price} munten",
  treeDaysShort: {
    one: "Nog {count} speeldag nodig om te groeien",
    other: "Nog {count} speeldagen nodig om te groeien"
  },
  treeAskPlant: {
    one: "Een {name} planten voor {price} munten? Dat levert {coins} munten extra per speeldag op, dus je verdient het in {count} speeldag terug. Dit kan niet ongedaan worden gemaakt.",
    other: "Een {name} planten voor {price} munten? Dat levert {coins} munten extra per speeldag op, dus je verdient het in {count} speeldagen terug. Dit kan niet ongedaan worden gemaakt."
  },
  treeAskGrow: {
    one: "Laten groeien tot een {name} voor {price} munten? Dat levert {coins} munten extra per speeldag op, dus je verdient het in {count} speeldag terug. Dit kan niet ongedaan worden gemaakt.",
    other: "Laten groeien tot een {name} voor {price} munten? Dat levert {coins} munten extra per speeldag op, dus je verdient het in {count} speeldagen terug. Dit kan niet ongedaan worden gemaakt."
  },
  treeAskNo: "Niet nu",
  treeAskYes: "Laten groeien",
  treeFull: "Je boom is volgroeid.",
  treeReset: "Nieuwe dag over {time}",
  treeOnCard: "Dominoboom: {name}",
  treeError: "Dat lukte nu niet. Probeer het opnieuw."
} as const satisfies TreeMessages;
