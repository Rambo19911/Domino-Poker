import type { LeaguePageMessages } from "./types";

export const ro = {
  title: "{league}: joc de domino zilnic gratuit în {site}",
  description: "Cum funcționează liga săptămânală din {site}: o partidă scurtă pe zi, aceleași piese pentru toată grupa, zece piese ca niveluri și un premiu în monede.",
  lead: "În liga săptămânală din {site} joci {rounds} runde pe zi împotriva boților. Toți jucătorii din grupa ta primesc aceleași piese, așa că rezultatele pot fi comparate.",
  account: "Ai nevoie de un cont gratuit pentru a juca în ligă.",
  contents: "Cuprins",
  coins: "Monedele sunt bani virtuali. Nu pot fi cumpărate sau vândute și nu au nicio valoare în afara jocului.",
  play: "Deschide liga",
  footer: "{league} face parte din {site}, un joc de browser gratuit și open-source.",
  shareImageAlt: "Zece coloane negre și aurii în trepte, cu câte o piesă de domino pe fiecare, una dintre ele luminată.",
  tableImageAlt: "Fereastra ligii: zece coloane cu piesele nivelurilor, punctele săptămânii și tabelul grupei.",
  tableImageCaption: "Fereastra ligii: nivelurile, săptămâna ta și grupa ta."
} as const satisfies LeaguePageMessages;
