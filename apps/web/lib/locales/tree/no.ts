import type { TreeMessages } from "./types";

export const no = {
  treeStep1: "Spire",
  treeStep2: "Ungtre",
  treeStep3: "Mynttre",
  treeStep4: "Kronetre",
  treeStep5: "Stjernetre",
  treePlantTitle: "Plant treet ditt",
  treePlantText: "Plant det én gang for mynter. Deretter gir det en frukt med mynter hver dag du fullfører et spill. Flere spilledager og flere mynter får det til å vokse. En dag uten spill koster ingenting.",
  treeText: {
    one: "{count} spilledag så langt. Hver dag du fullfører et spill, vokser det frem en frukt; de {keep} siste venter på deg.",
    other: "{count} spilledager så langt. Hver dag du fullfører et spill, vokser det frem en frukt; de {keep} siste venter på deg."
  },
  treeCollect: "Hent {coins}",
  treeNoFruit: "Ingen frukt nå. Fullfør et spill i dag, så vokser det frem en frukt.",
  treeCollected: "Hentet i dag. Neste frukt vokser frem på din neste spilledag.",
  treePerDay: "{coins} per spilledag",
  treePayback: {
    one: "tjener seg inn på {count} spilledag",
    other: "tjener seg inn på {count} spilledager"
  },
  treeNeedsDays: {
    one: "trenger {count} dag",
    other: "trenger {count} dager"
  },
  treeNow: "Nå",
  treeGrown: "Fullført",
  treePlant: "Plant det for {coins}",
  treeGrow: "La det vokse for {coins}",
  treeCoinsShort: "{have} av {price} mynter",
  treeDaysShort: {
    one: "{count} spilledag til for å vokse",
    other: "{count} spilledager til for å vokse"
  },
  treeAskPlant: {
    one: "Plante {name} for {price} mynter? Det gir {coins} mynter ekstra per spilledag, så det tjener seg inn på {count} spilledag. Dette kan ikke angres.",
    other: "Plante {name} for {price} mynter? Det gir {coins} mynter ekstra per spilledag, så det tjener seg inn på {count} spilledager. Dette kan ikke angres."
  },
  treeAskGrow: {
    one: "La treet vokse til {name} for {price} mynter? Det gir {coins} mynter ekstra per spilledag, så det tjener seg inn på {count} spilledag. Dette kan ikke angres.",
    other: "La treet vokse til {name} for {price} mynter? Det gir {coins} mynter ekstra per spilledag, så det tjener seg inn på {count} spilledager. Dette kan ikke angres."
  },
  treeAskNo: "Ikke nå",
  treeAskYes: "La det vokse",
  treeFull: "Treet ditt er fullt utvokst.",
  treeReset: "Ny dag om {time}",
  treeOnCard: "Dominotreet: {name}",
  treeError: "Kunne ikke gjøre det akkurat nå. Prøv igjen."
} as const satisfies TreeMessages;
