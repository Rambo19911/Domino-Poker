import type { LeaguePageMessages } from "./types";

export const lt = {
  title: "{league}: nemokamas kasdienis domino žaidimas – {site}",
  description: "Kaip veikia {site} savaitės lyga: viena trumpa partija per dieną, tie patys kauliukai visai grupei, dešimt lygių su kauliukais ir prizas monetomis.",
  lead: "{site} savaitės lygoje kasdien žaidžiate {rounds} raundus prieš botus. Visi jūsų grupės žaidėjai gauna tuos pačius kauliukus, todėl rezultatus galima palyginti.",
  account: "Norint žaisti lygoje, reikia nemokamos paskyros.",
  contents: "Turinys",
  coins: "Monetos yra tik žaidimo pinigai. Jų negalima pirkti ar parduoti, o už žaidimo ribų jos neturi jokios vertės.",
  play: "Atidaryti lygą",
  footer: "{league} yra nemokamo atvirojo kodo naršyklinio žaidimo {site} dalis.",
  shareImageAlt: "Dešimt laiptais išdėstytų juodos ir aukso spalvos stulpelių, ant kiekvieno – po domino kauliuką, vienas jų apšviestas.",
  tableImageAlt: "Lygos langas: dešimt stulpelių su lygių kauliukais, savaitės taškai ir grupės lentelė.",
  tableImageCaption: "Lygos langas: lygiai, jūsų savaitė ir jūsų grupė."
} as const satisfies LeaguePageMessages;
