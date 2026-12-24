import type { TreeMessages } from "./types";

export const da = {
  treeStep1: "Spire",
  treeStep2: "Ungt træ",
  treeStep3: "Mønttræ",
  treeStep4: "Kronetræ",
  treeStep5: "Stjernetræ",
  treePlantTitle: "Plant dit træ",
  treePlantText: "Plant det én gang for mønter. Derefter giver det en frugt med mønter hver dag, du gennemfører et spil. Flere spilledage og flere mønter får det til at vokse. En dag uden spil koster ingenting.",
  treeText: {
    one: "{count} spilledag indtil nu. Hver dag, du gennemfører et spil, vokser der en frugt frem; de seneste {keep} venter på dig.",
    other: "{count} spilledage indtil nu. Hver dag, du gennemfører et spil, vokser der en frugt frem; de seneste {keep} venter på dig."
  },
  treeCollect: "Hent {coins}",
  treeNoFruit: "Ingen frugt lige nu. Gennemfør et spil i dag, så vokser der en frem.",
  treeCollected: "Hentet i dag. Næste frugt vokser frem på din næste spilledag.",
  treePerDay: "{coins} pr. spilledag",
  treePayback: {
    one: "tjener sig ind på {count} spilledag",
    other: "tjener sig ind på {count} spilledage"
  },
  treeNeedsDays: {
    one: "kræver {count} dag",
    other: "kræver {count} dage"
  },
  treeNow: "Nu",
  treeGrown: "Opnået",
  treePlant: "Plant for {coins}",
  treeGrow: "Lad det vokse for {coins}",
  treeCoinsShort: "{have} af {price} mønter",
  treeDaysShort: {
    one: "{count} spilledag mere for at vokse",
    other: "{count} spilledage mere for at vokse"
  },
  treeAskPlant: {
    one: "Vil du plante en {name} for {price} mønter? Den giver {coins} ekstra mønter pr. spilledag, så den tjener sig ind på {count} spilledag. Dette kan ikke fortrydes.",
    other: "Vil du plante en {name} for {price} mønter? Den giver {coins} ekstra mønter pr. spilledag, så den tjener sig ind på {count} spilledage. Dette kan ikke fortrydes."
  },
  treeAskGrow: {
    one: "Vil du lade det vokse til et {name} for {price} mønter? Det giver {coins} ekstra mønter pr. spilledag, så det tjener sig ind på {count} spilledag. Dette kan ikke fortrydes.",
    other: "Vil du lade det vokse til et {name} for {price} mønter? Det giver {coins} ekstra mønter pr. spilledag, så det tjener sig ind på {count} spilledage. Dette kan ikke fortrydes."
  },
  treeAskNo: "Ikke nu",
  treeAskYes: "Lad det vokse",
  treeFull: "Dit træ er fuldt udvokset.",
  treeReset: "Ny dag om {time}",
  treeOnCard: "Dominotræ: {name}",
  treeError: "Det lykkedes ikke lige nu. Prøv igen."
} as const satisfies TreeMessages;
