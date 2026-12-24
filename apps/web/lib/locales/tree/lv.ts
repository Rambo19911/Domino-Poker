import type { TreeMessages } from "./types";

export const lv = {
  treeStep1: "Asns",
  treeStep2: "Stāds",
  treeStep3: "Monētu koks",
  treeStep4: "Kroņu koks",
  treeStep5: "Zvaigžņu koks",
  treePlantTitle: "Iestādi savu koku",
  treePlantText: "Iestādi to vienreiz par monētām. Pēc tam katru dienu, kad pabeidz spēli, tas dod augli ar monētām. Vairāk spēles dienu un vairāk monētu ļauj tam augt. Diena bez spēles neko nemaksā.",
  treeText: {
    zero: "Līdz šim {count} spēles dienu. Katru dienu, kad pabeidz spēli, izaug auglis; pēdējie {keep} tevi gaida.",
    one: "Līdz šim {count} spēles diena. Katru dienu, kad pabeidz spēli, izaug auglis; pēdējie {keep} tevi gaida.",
    other: "Līdz šim {count} spēles dienas. Katru dienu, kad pabeidz spēli, izaug auglis; pēdējie {keep} tevi gaida."
  },
  treeCollect: "Savākt {coins}",
  treeNoFruit: "Šobrīd augļu nav. Pabeidz šodien spēli, un viens izaugs.",
  treeCollected: "Šodien savākts. Nākamais auglis izaugs nākamajā spēles dienā.",
  treePerDay: "{coins} par spēles dienu",
  treePayback: {
    zero: "atmaksājas {count} spēles dienās",
    one: "atmaksājas {count} spēles dienā",
    other: "atmaksājas {count} spēles dienās"
  },
  treeNeedsDays: {
    zero: "vajag {count} dienu",
    one: "vajag {count} dienu",
    other: "vajag {count} dienas"
  },
  treeNow: "Tagad",
  treeGrown: "Izaudzis",
  treePlant: "Iestādīt par {coins}",
  treeGrow: "Audzēt par {coins}",
  treeCoinsShort: "{have} no {price} monētām",
  treeDaysShort: {
    zero: "Vēl {count} spēles dienu, lai augtu",
    one: "Vēl {count} spēles diena, lai augtu",
    other: "Vēl {count} spēles dienas, lai augtu"
  },
  treeAskPlant: {
    zero: "Iestādīt koku „{name}” par {price} monētām? Tas katrā spēles dienā dod par {coins} monētām vairāk, tāpēc atmaksājas {count} spēles dienās. To nevar atcelt.",
    one: "Iestādīt koku „{name}” par {price} monētām? Tas katrā spēles dienā dod par {coins} monētām vairāk, tāpēc atmaksājas {count} spēles dienā. To nevar atcelt.",
    other: "Iestādīt koku „{name}” par {price} monētām? Tas katrā spēles dienā dod par {coins} monētām vairāk, tāpēc atmaksājas {count} spēles dienās. To nevar atcelt."
  },
  treeAskGrow: {
    zero: "Audzēt koku līdz posmam „{name}” par {price} monētām? Tas katrā spēles dienā dod par {coins} monētām vairāk, tāpēc atmaksājas {count} spēles dienās. To nevar atcelt.",
    one: "Audzēt koku līdz posmam „{name}” par {price} monētām? Tas katrā spēles dienā dod par {coins} monētām vairāk, tāpēc atmaksājas {count} spēles dienā. To nevar atcelt.",
    other: "Audzēt koku līdz posmam „{name}” par {price} monētām? Tas katrā spēles dienā dod par {coins} monētām vairāk, tāpēc atmaksājas {count} spēles dienās. To nevar atcelt."
  },
  treeAskNo: "Ne tagad",
  treeAskYes: "Audzēt",
  treeFull: "Tavs koks ir pilnībā izaudzis.",
  treeReset: "Jauna diena pēc {time}",
  treeOnCard: "Domino koks: {name}",
  treeError: "Šobrīd tas neizdevās. Mēģini vēlreiz."
} as const satisfies TreeMessages;
