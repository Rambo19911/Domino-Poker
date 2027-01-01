import type { DailyMessages } from "./types";

export const lv = {
  dailyTitle: "Ikdienas balvas",
  dailyTabs: "Loga sadaļas",
  dailyTabTasks: "Uzdevumi",
  dailyTabWheel: "Rats",
  dailyTabTree: "Koks",
  dailyTabPuzzles: "Mīklas",
  dailyWaits: "šeit tevi kaut kas gaida",
  wheelReady: {
    zero: "{count} pieejamu griezienu",
    one: "{count} pieejams grieziens",
    other: "{count} pieejami griezieni"
  },
  wheelNone: "Spēlē, lai iegūtu griezienu",
  wheelDone: "Šodien visi griezieni izmantoti",
  wheelRule: "Pabeidz spēli, uzvarot vai zaudējot, un saņem bezmaksas griezienu. Līdz {spins} griezieniem dienā. Spēļu automāti, treniņu piramīdas un mīklas neskaitās.",
  wheelSpin: "Griezt",
  wheelSkip: "Izlaist",
  wheelPlay: "Spēlēt spēli",
  wheelTomorrow: "Atgriezies rīt",
  wheelGolden: "Zelta grieziens",
  wheelGoldenTitle: "Tavs zelta grieziens",
  wheelGoldenReady: "Zelta grieziens pieejams",
  wheelGoldenIn: {
    zero: "Vēl {count} dienu ar griezienu līdz zelta griezienam",
    one: "Vēl {count} diena ar griezienu līdz zelta griezienam",
    other: "Vēl {count} dienas ar griezienu līdz zelta griezienam"
  },
  wheelRingOpens: "Atveras aplis",
  wheelRing: "APLIS",
  wheelRespin: "+{coins} un jauns grieziens",
  wheelOdds: "Visiem {fields} lauciņiem ir vienāda iespēja: 1 no {fields}. Bultiņas dod {coins} un jaunu griezienu.",
  wheelRingOdds: "0-0 atver apli: {prizes}, katram 1 no {fields}. Vidēji grieziens dod {average} monētas.",
  wheelGoldenOdds: "Aplis: {prizes}, katram 1 no {fields}. Vidēji tas dod {average} monētas.",
  wheelReset: "Jauni griezieni pēc {time}",
  wheelLate: "Vakardienas griezieni: izmanto {time} laikā",
  wheelMarks: "Griezieni šodien: pieejami {ready}, izmantoti {used}, ne vairāk kā {spins}",
  wheelError: "Šobrīd neizdevās iegriezt ratu. Mēģini vēlreiz.",
  dailyGoal: {
    zero: "Uzvari spēli ar {count} raundiem ({difficulty})",
    one: "Uzvari spēli ar {count} raundu ({difficulty})",
    other: "Uzvari spēli ar {count} raundiem ({difficulty})"
  },
  weeklyGoalMp: {
    zero: "Nospēlē un pabeidz {count} daudzspēlētāju spēles",
    one: "Nospēlē un pabeidz {count} daudzspēlētāju spēli",
    other: "Nospēlē un pabeidz {count} daudzspēlētāju spēles"
  },
  weeklyGoalWinEpic: {
    zero: "Uzvari {count} spēles ar {rounds} raundiem (Epic)",
    one: "Uzvari {count} spēli ar {rounds} raundiem (Epic)",
    other: "Uzvari {count} spēles ar {rounds} raundiem (Epic)"
  }
} as const satisfies DailyMessages;
