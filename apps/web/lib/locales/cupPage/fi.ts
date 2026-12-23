import type { CupPageMessages } from "./types";

/** The public Weekly Cup page's own texts, Finnish. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const fi = {
  title: "{cup} — viikoittainen {site} -turnaus",
  description: "Viikoittainen {site} -turnaus: miten reaaliaikainen pudotuspeli pelataan, ilmoittautuminen ja läsnäolon vahvistus, ajat sekä palkintopotin jako.",
  lead: "{cup} on viikoittainen {site} -turnaus: reaaliaikainen pudotuspeli, johon voi osallistua jokainen pelaaja, jolla on tili. Osallistumismaksu ja palkinnot ovat kultakolikoita, pelin virtuaalista valuuttaa, jolla ei ole todellista arvoa.",
  contents: "Sisällys",
  starts: "Alkaa joka viikko",
  patrons: "Turnauksen alkuun asti kuka tahansa pelaaja, jolla on tili, voi lahjoittaa kolikoita: puolet menee palkintoihin, puolet poistuu pelistä. Tukijat kantavat merkkiä finaalin päättymiseen asti ja saavat pitää tunnuksen ja pokaalin. Jos turnaus perutaan, jokainen kolikko palautuu.",
  play: "Avaa turnaus pelissä",
  footer: "{cup} on osa {site} -peliä, joka on ilmainen avoimen lähdekoodin selainpeli.",
  shareImageAlt: "{cup}: turnauksen yleiskuva ilmoittautumisen ollessa auki, näkyvissä lähtölaskenta seuraavaan alkuun, palkintopotti ja sen jako finalistien kesken, tie alkueristä finaaliin sekä Weekly Cup -tunnus."
} as const satisfies CupPageMessages;
