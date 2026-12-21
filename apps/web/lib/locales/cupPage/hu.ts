import type { CupPageMessages } from "./types";

/** The public Weekly Cup page's own texts, Hungarian. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const hu = {
  title: "{cup} — a {site} heti versenye",
  description: "A {site} heti versenye: hogyan zajlik az élő, egyenes kieséses verseny, a nevezés és a visszaigazolás, az időmérés és a nyereményalap elosztása.",
  lead: "A {cup} a {site} heti versenye: élő, egyenes kieséses verseny, amelyen minden fiókkal rendelkező játékos részt vehet. A nevezési díj és a nyeremények aranyérmék, a játék virtuális pénzneme, amelynek nincs valós értéke.",
  contents: "Tartalom",
  starts: "Minden héten indul",
  play: "A verseny megnyitása a játékban",
  footer: "A {cup} a {site} része, amely ingyenes, nyílt forráskódú böngészős játék.",
  shareImageAlt: "{cup}: a verseny áttekintése nyitott nevezéssel, rajta a visszaszámlálás a következő rajtig, a nyereményalap és elosztása a döntősök között, az út a selejtezőktől a döntőig, valamint a Weekly Cup embléma."
} as const satisfies CupPageMessages;
