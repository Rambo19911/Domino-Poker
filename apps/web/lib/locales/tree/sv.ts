import type { TreeMessages } from "./types";

export const sv = {
  treeStep1: "Grodd",
  treeStep2: "Ungträd",
  treeStep3: "Myntträd",
  treeStep4: "Kronträd",
  treeStep5: "Stjärnträd",
  treePlantTitle: "Plantera ditt träd",
  treePlantText: "Plantera det en gång för mynt. Sedan ger det en frukt med mynt varje dag du spelar klart ett parti. Fler speldagar och fler mynt får det att växa. En dag utan spel kostar inget.",
  treeText: {
    one: "{count} speldag hittills. Varje dag du spelar klart ett parti växer en frukt fram; de {keep} senaste väntar på dig.",
    other: "{count} speldagar hittills. Varje dag du spelar klart ett parti växer en frukt fram; de {keep} senaste väntar på dig."
  },
  treeCollect: "Hämta {coins}",
  treeNoFruit: "Ingen frukt just nu. Spela klart ett parti idag så växer en fram.",
  treeCollected: "Hämtat idag. Nästa frukt växer fram på din nästa speldag.",
  treePerDay: "{coins} per speldag",
  treePayback: {
    one: "betalar sig på {count} speldag",
    other: "betalar sig på {count} speldagar"
  },
  treeNeedsDays: {
    one: "kräver {count} dag",
    other: "kräver {count} dagar"
  },
  treeNow: "Nu",
  treeGrown: "Klar",
  treePlant: "Plantera för {coins}",
  treeGrow: "Låt det växa för {coins}",
  treeCoinsShort: "{have} av {price} mynt",
  treeDaysShort: {
    one: "{count} speldag till för att växa",
    other: "{count} speldagar till för att växa"
  },
  treeAskPlant: {
    one: "Plantera en {name} för {price} mynt? Det ger {coins} mynt extra per speldag, så det betalar sig på {count} speldag. Det går inte att ångra.",
    other: "Plantera en {name} för {price} mynt? Det ger {coins} mynt extra per speldag, så det betalar sig på {count} speldagar. Det går inte att ångra."
  },
  treeAskGrow: {
    one: "Låta trädet växa till ett {name} för {price} mynt? Det ger {coins} mynt extra per speldag, så det betalar sig på {count} speldag. Det går inte att ångra.",
    other: "Låta trädet växa till ett {name} för {price} mynt? Det ger {coins} mynt extra per speldag, så det betalar sig på {count} speldagar. Det går inte att ångra."
  },
  treeAskNo: "Inte nu",
  treeAskYes: "Låt det växa",
  treeFull: "Ditt träd är fullvuxet.",
  treeReset: "Ny dag om {time}",
  treeOnCard: "Dominoträd: {name}",
  treeError: "Det gick inte just nu. Försök igen."
} as const satisfies TreeMessages;
