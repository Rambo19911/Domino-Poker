import type { TutorialMessages } from "./types";

/** The first game's hints, Finnish; the keys are English's (`en.ts`). */
export const fi = {
  play: "Napauta korostettua laattaa pelataksesi sen: jokin sen luvuista sopii rivin päähän.",
  chooseEnd: "Tämä laatta sopii rivin kumpaankin päähän. Napauta päätä, johon haluat sen.",
  clock: "Vuoro kestää {seconds} sekuntia. Sen jälkeen peli pelaa laatan puolestasi.",
  pass: "Mikään laattasi ei sovi, joten peli ohittaa vuoron puolestasi. Nostettavia laattoja ei ole.",
  roundWon: "Viimeisen laattansa pelannut voittaa kierroksen ja saa muiden käsiin jääneet pisteet.",
  blocked: "Jos kukaan ei voi pelata, pienin käsi voittaa kierroksen. Tasapelissä kukaan ei saa pisteitä.",
  target: "Pisteet kertyvät kierros kierrokselta. Pelin voittaa se, joka saa ensin {target} pistettä.",
  skip: "Ohita opastus"
} as const satisfies TutorialMessages;
