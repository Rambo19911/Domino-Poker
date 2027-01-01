import type { DailyMessages } from "./types";

export const lt = {
  dailyTitle: "Kasdieniai apdovanojimai",
  dailyTabs: "Lango dalys",
  dailyTabTasks: "Užduotys",
  dailyTabWheel: "Ratas",
  dailyTabTree: "Medis",
  dailyTabPuzzles: "Galvosūkiai",
  dailyWaits: "čia kažkas laukia",
  wheelReady: {
    one: "{count} sukimas paruoštas",
    few: "{count} sukimai paruošti",
    other: "{count} sukimų paruošta"
  },
  wheelNone: "Žaiskite dėl sukimo",
  wheelDone: "Visi šiandienos sukimai panaudoti",
  wheelRule: "Užbaikite partiją — nesvarbu, laimėsite ar pralaimėsite — ir gaukite nemokamą sukimą. Iki {spins} per dieną. Lošimo automatai, treniruočių piramidės ir galvosūkiai neskaičiuojami.",
  wheelSpin: "Sukti",
  wheelSkip: "Praleisti",
  wheelPlay: "Žaisti partiją",
  wheelTomorrow: "Grįžkite rytoj",
  wheelGolden: "Auksinis sukimas",
  wheelGoldenTitle: "Jūsų auksinis sukimas",
  wheelGoldenReady: "Auksinis sukimas paruoštas",
  wheelGoldenIn: {
    one: "Dar {count} sukimo diena iki auksinio sukimo",
    few: "Dar {count} sukimo dienos iki auksinio sukimo",
    other: "Dar {count} sukimo dienų iki auksinio sukimo"
  },
  wheelRingOpens: "Žiedas atsiveria",
  wheelRing: "ŽIEDAS",
  wheelRespin: "+{coins} ir naujas sukimas",
  wheelOdds: "Visų {fields} laukelių tikimybė vienoda: 1 iš {fields}. Rodyklės duoda {coins} ir naują sukimą.",
  wheelRingOdds: "0-0 atveria žiedą: {prizes}, kiekvieno tikimybė 1 iš {fields}. Vidutiniškai sukimas duoda {average} monetas.",
  wheelGoldenOdds: "Žiedas: {prizes}, kiekvieno tikimybė 1 iš {fields}. Vidutiniškai jis duoda {average} monetas.",
  wheelReset: "Nauji sukimai po {time}",
  wheelLate: "Vakarykščiai sukimai: panaudokite juos per {time}",
  wheelMarks: "Šiandienos sukimai: paruošta {ready}, panaudota {used}, daugiausia {spins}",
  wheelError: "Dabar nepavyko pasukti. Bandykite dar kartą.",
  dailyGoal: {
    one: "Laimėk partiją su {count} raundu ({difficulty})",
    few: "Laimėk partiją su {count} raundais ({difficulty})",
    other: "Laimėk partiją su {count} raundų ({difficulty})"
  },
  weeklyGoalMp: {
    one: "Sužaisk ir užbaik {count} kelių žaidėjų partiją",
    few: "Sužaisk ir užbaik {count} kelių žaidėjų partijas",
    other: "Sužaisk ir užbaik {count} kelių žaidėjų partijų"
  },
  weeklyGoalWinEpic: {
    one: "Laimėk {count} partiją su {rounds} raundų (Epic)",
    few: "Laimėk {count} partijas su {rounds} raundų (Epic)",
    other: "Laimėk {count} partijų su {rounds} raundų (Epic)"
  }
} as const satisfies DailyMessages;
