import type { TutorialMessages } from "./types";

/** The first game's hints, Hungarian; the keys are English's (`en.ts`). */
export const hu = {
  play: "Koppints egy kiemelt kőre a letételéhez: egyik száma egyezik a sor egyik végével.",
  chooseEnd: "Ez a kő a sor mindkét végére illik. Koppints arra a végre, ahová tenni szeretnéd.",
  clock: "Egy lépésre {seconds} másodperc jut. Utána a játék letesz egy követ helyetted.",
  pass: "Egyik köved sem illik, ezért a játék passzol helyetted. Nincs miből követ húzni.",
  roundWon: "Aki leteszi az utolsó kövét, megnyeri a kört, és megkapja a többiek kezében maradt pontokat.",
  blocked: "Ha senki sem tud lépni, a legkevesebb pontú kéz nyer. Döntetlennél nincs pont.",
  target: "A pontok körről körre összeadódnak. Az nyer, aki először éri el a(z) {target} pontot.",
  skip: "Útmutató kihagyása"
} as const satisfies TutorialMessages;
