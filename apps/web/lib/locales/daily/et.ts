import type { DailyMessages } from "./types";

export const et = {
  dailyTitle: "Päevaauhinnad",
  dailyTabs: "Akna osad",
  dailyTabTasks: "Ülesanded",
  dailyTabWheel: "Ratas",
  dailyTabTree: "Puu",
  dailyTabPuzzles: "Mõistatused",
  dailyWaits: "siin ootab midagi",
  wheelReady: {
    one: "{count} keerutus valmis",
    other: "{count} keerutust valmis"
  },
  wheelNone: "Mängi, et saada keerutus",
  wheelDone: "Kõik tänased keerutused kasutatud",
  wheelRule: "Mängi mäng lõpuni, ükskõik kas võidad või kaotad, ja saad tasuta keerutuse. Kuni {spins} päevas. Slotid, harjutuspüramiidid ja mõistatused arvesse ei lähe.",
  wheelSpin: "Keeruta",
  wheelSkip: "Jäta vahele",
  wheelPlay: "Mängi üks mäng",
  wheelTomorrow: "Tule homme tagasi",
  wheelGolden: "Kuldne keerutus",
  wheelGoldenTitle: "Sinu kuldne keerutus",
  wheelGoldenReady: "Kuldne keerutus valmis",
  wheelGoldenIn: {
    one: "Veel {count} keerutuspäev kuldse keerutuseni",
    other: "Veel {count} keerutuspäeva kuldse keerutuseni"
  },
  wheelRingOpens: "Ring avaneb",
  wheelRing: "RING",
  wheelRespin: "+{coins} ja uus keerutus",
  wheelOdds: "Kõigil {fields} väljal on võrdne võimalus: 1/{fields}. Nooled annavad {coins} münti ja uue keerutuse.",
  wheelRingOdds: "0-0 avab ringi: {prizes}, igaüks 1/{fields}. Keskmiselt annab keerutus {average} münti.",
  wheelGoldenOdds: "Ring: {prizes}, igaüks 1/{fields}. Keskmiselt annab see {average} münti.",
  wheelReset: "Uued keerutused {time} pärast",
  wheelLate: "Eilsed keerutused: kasuta {time} jooksul",
  wheelMarks: "Tänased keerutused: {ready} valmis, {used} kasutatud, kuni {spins}",
  wheelError: "Praegu ei saanud keerutada. Proovi uuesti.",
  dailyGoal: {
    one: "Võida mäng {count} vooruga ({difficulty})",
    other: "Võida mäng {count} vooruga ({difficulty})"
  },
  weeklyGoalMp: {
    one: "Mängi ja lõpeta {count} mitmikmängu partii",
    other: "Mängi ja lõpeta {count} mitmikmängu partiid"
  },
  weeklyGoalWinEpic: {
    one: "Võida {count} mäng {rounds} vooruga (Epic)",
    other: "Võida {count} mängu {rounds} vooruga (Epic)"
  }
} as const satisfies DailyMessages;
