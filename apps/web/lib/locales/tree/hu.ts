import type { TreeMessages } from "./types";

export const hu = {
  treeStep1: "Csemete",
  treeStep2: "Fácska",
  treeStep3: "Érmefa",
  treeStep4: "Koronafa",
  treeStep5: "Csillagfa",
  treePlantTitle: "Ültesd el a fádat",
  treePlantText: "Ültesd el egyszer érmékért. Ezután minden nap, amikor befejezel egy játékot, érméket érő gyümölcsöt terem. Több játéknappal és több érmével továbbnövesztheted. Ha egy nap nem játszol, nem veszítesz semmit.",
  treeText: {
    one: "Eddig {count} játéknap. Minden nap, amikor befejezel egy játékot, terem egy gyümölcs; az utolsó {keep} megvár.",
    other: "Eddig {count} játéknap. Minden nap, amikor befejezel egy játékot, terem egy gyümölcs; az utolsó {keep} megvár."
  },
  treeCollect: "Begyűjtés: {coins}",
  treeNoFruit: "Most nincs gyümölcs. Fejezz be ma egy játékot, és terem egy.",
  treeCollected: "Mára begyűjtve. Az új gyümölcs a következő játéknapodon terem.",
  treePerDay: "{coins} / játéknap",
  treePayback: {
    one: "{count} játéknap alatt térül meg",
    other: "{count} játéknap alatt térül meg"
  },
  treeNeedsDays: {
    one: "{count} nap kell",
    other: "{count} nap kell"
  },
  treeNow: "Jelenlegi",
  treeGrown: "Elérve",
  treePlant: "Ültetés {coins} érméért",
  treeGrow: "Növesztés {coins} érméért",
  treeCoinsShort: "{have} / {price} érme",
  treeDaysShort: {
    one: "Még {count} játéknap a növesztéshez",
    other: "Még {count} játéknap a növesztéshez"
  },
  treeAskPlant: {
    one: "Elülteted a fát ({name}) {price} érméért? Minden játéknapon {coins} érmével többet ad, így {count} játéknap alatt térül meg. Ez nem vonható vissza.",
    other: "Elülteted a fát ({name}) {price} érméért? Minden játéknapon {coins} érmével többet ad, így {count} játéknap alatt térül meg. Ez nem vonható vissza."
  },
  treeAskGrow: {
    one: "Továbbnöveszted a következő szintre ({name}) {price} érméért? Minden játéknapon {coins} érmével többet ad, így {count} játéknap alatt térül meg. Ez nem vonható vissza.",
    other: "Továbbnöveszted a következő szintre ({name}) {price} érméért? Minden játéknapon {coins} érmével többet ad, így {count} játéknap alatt térül meg. Ez nem vonható vissza."
  },
  treeAskNo: "Most nem",
  treeAskYes: "Növesztés",
  treeFull: "A fád teljesen megnőtt.",
  treeReset: "Új nap {time} múlva",
  treeOnCard: "Dominófa: {name}",
  treeError: "Ez most nem sikerült. Próbáld újra."
} as const satisfies TreeMessages;
