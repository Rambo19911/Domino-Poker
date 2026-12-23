import type { CupPageMessages } from "./types";

/** The public Weekly Cup page's own texts, Estonian. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const et = {
  title: "{cup} — iganädalane {site} turniir",
  description: "Iganädalane {site} turniir: kuidas reaalajas väljalangemisturniir käib, registreerimine ja kohaloleku kinnitamine, ajad ning auhinnafondi jagamine.",
  lead: "{cup} on iganädalane {site} turniir: reaalajas väljalangemisturniir, kus saab osaleda iga kontoga mängija. Osalustasu ja auhinnad on kuldmündid, mängu virtuaalne valuuta, millel pole päris väärtust.",
  contents: "Sisukord",
  starts: "Algab igal nädalal",
  patrons: "Kuni alguseni saab iga kontoga mängija münte annetada: pool läheb auhindadeks, pool kaob mängust. Toetajad kannavad finaali lõpuni märki ning neile jäävad embleem ja karikas. Kui turniir tühistatakse, tuleb iga münt tagasi.",
  play: "Ava turniir mängus",
  footer: "{cup} on osa mängust {site} — tasuta avatud lähtekoodiga brauserimängust.",
  shareImageAlt: "{cup}: turniiri ülevaade avatud registreerimisega, näha on loendur järgmise alguseni, auhinnafond ja selle jagunemine finalistide vahel, tee eelvoorust finaali ning Weekly Cupi embleem."
} as const satisfies CupPageMessages;
