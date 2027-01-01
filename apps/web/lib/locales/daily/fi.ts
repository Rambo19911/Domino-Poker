import type { DailyMessages } from "./types";

export const fi = {
  dailyTitle: "Päivittäiset palkinnot",
  dailyTabs: "Ikkunan osiot",
  dailyTabTasks: "Tehtävät",
  dailyTabWheel: "Pyörä",
  dailyTabTree: "Puu",
  dailyTabPuzzles: "Pulmat",
  dailyWaits: "täällä odottaa jotain",
  wheelReady: {
    one: "{count} pyöräytys valmiina",
    other: "{count} pyöräytystä valmiina"
  },
  wheelNone: "Pelaa saadaksesi pyöräytyksen",
  wheelDone: "Päivän pyöräytykset käytetty",
  wheelRule: "Pelaa peli loppuun, voititpa tai hävisit, ja saat ilmaisen pyöräytyksen. Enintään {spins} päivässä. Kolikkopeliä, harjoituspyramideja ja pulmia ei lasketa.",
  wheelSpin: "Pyöräytä",
  wheelSkip: "Ohita",
  wheelPlay: "Pelaa peli",
  wheelTomorrow: "Palaa huomenna",
  wheelGolden: "Kultainen pyöräytys",
  wheelGoldenTitle: "Kultainen pyöräytyksesi",
  wheelGoldenReady: "Kultainen pyöräytys valmiina",
  wheelGoldenIn: {
    one: "Vielä {count} pyöräytyspäivä kultaiseen pyöräytykseen",
    other: "Vielä {count} pyöräytyspäivää kultaiseen pyöräytykseen"
  },
  wheelRingOpens: "Kehä avautuu",
  wheelRing: "KEHÄ",
  wheelRespin: "+{coins} ja uusi pyöräytys",
  wheelOdds: "Kaikilla {fields} sektorilla on sama todennäköisyys: 1/{fields}. Nuolet antavat {coins} kolikkoa ja uuden pyöräytyksen.",
  wheelRingOdds: "0-0 avaa kehän: {prizes}, kunkin todennäköisyys 1/{fields}. Pyöräytys antaa keskimäärin {average} kolikkoa.",
  wheelGoldenOdds: "Kehä: {prizes}, kunkin todennäköisyys 1/{fields}. Se antaa keskimäärin {average} kolikkoa.",
  wheelReset: "Uusiin pyöräytyksiin: {time}",
  wheelLate: "Eilisen pyöräytykset: käytettävissä vielä {time}",
  wheelMarks: "Pyöräytykset tänään: {ready} valmiina, {used} käytetty, enintään {spins}",
  wheelError: "Pyöräytys ei onnistunut juuri nyt. Yritä uudelleen.",
  dailyGoal: {
    one: "Voita peli, jossa on {count} kierros ({difficulty})",
    other: "Voita peli, jossa on {count} kierrosta ({difficulty})"
  },
  weeklyGoalMp: {
    one: "Pelaa ja pelaa loppuun {count} moninpeli",
    other: "Pelaa ja pelaa loppuun {count} moninpeliä"
  },
  weeklyGoalWinEpic: {
    one: "Voita {count} peli, jossa on {rounds} kierrosta (Epic)",
    other: "Voita {count} peliä, joissa on {rounds} kierrosta (Epic)"
  }
} as const satisfies DailyMessages;
