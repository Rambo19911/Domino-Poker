import type { TreeMessages } from "./types";

export const et = {
  treeStep1: "Istik",
  treeStep2: "Noorpuu",
  treeStep3: "Mündipuu",
  treeStep4: "Kroonipuu",
  treeStep5: "Tähepuu",
  treePlantTitle: "Istuta oma puu",
  treePlantText: "Istuta see ühe korra müntide eest. Seejärel annab puu müntidega vilja igal päeval, kui lõpetad mängu. Kui kogud rohkem mängupäevi ja münte, saad puud kasvatada. Mänguta päeval ei kaota sa midagi.",
  treeText: {
    one: "Seni {count} mängupäev. Igal päeval, kui lõpetad mängu, kasvab vili; viimased {keep} ootavad sind.",
    other: "Seni {count} mängupäeva. Igal päeval, kui lõpetad mängu, kasvab vili; viimased {keep} ootavad sind."
  },
  treeCollect: "Korja {coins}",
  treeNoFruit: "Praegu vilju pole. Lõpeta täna üks mäng ja kasvab uus vili.",
  treeCollected: "Täna korjatud. Järgmine vili kasvab järgmisel mängupäeval.",
  treePerDay: "{coins} igal mängupäeval",
  treePayback: {
    one: "tasub end ära {count} mängupäevaga",
    other: "tasub end ära {count} mängupäevaga"
  },
  treeNeedsDays: {
    one: "vajab {count} päeva",
    other: "vajab {count} päeva"
  },
  treeNow: "Praegu",
  treeGrown: "Kasvanud",
  treePlant: "Istuta {coins} eest",
  treeGrow: "Kasvata {coins} eest",
  treeCoinsShort: "{have} / {price} münti",
  treeDaysShort: {
    one: "Kasvamiseks veel {count} mängupäev",
    other: "Kasvamiseks veel {count} mängupäeva"
  },
  treeAskPlant: {
    one: "Kas istutada {name} {price} mündi eest? See lisab igale mängupäevale {coins} münti ja tasub end ära {count} mängupäevaga. Seda ei saa tagasi võtta.",
    other: "Kas istutada {name} {price} mündi eest? See lisab igale mängupäevale {coins} münti ja tasub end ära {count} mängupäevaga. Seda ei saa tagasi võtta."
  },
  treeAskGrow: {
    one: "Kas kasvatada puu {price} mündi eest tasemele {name}? See lisab igale mängupäevale {coins} münti ja tasub end ära {count} mängupäevaga. Seda ei saa tagasi võtta.",
    other: "Kas kasvatada puu {price} mündi eest tasemele {name}? See lisab igale mängupäevale {coins} münti ja tasub end ära {count} mängupäevaga. Seda ei saa tagasi võtta."
  },
  treeAskNo: "Mitte praegu",
  treeAskYes: "Kasvata",
  treeFull: "Sinu puu on täiskasvanud.",
  treeReset: "Uue päevani: {time}",
  treeOnCard: "Doominopuu: {name}",
  treeError: "Seda ei saanud praegu teha. Proovi uuesti."
} as const satisfies TreeMessages;
