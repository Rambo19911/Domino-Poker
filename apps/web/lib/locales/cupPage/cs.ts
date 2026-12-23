import type { CupPageMessages } from "./types";

/** The public Weekly Cup page's own texts, Czech. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const cs = {
  title: "{cup} — týdenní turnaj {site}",
  description: "Týdenní turnaj {site}: jak probíhá živý vyřazovací turnaj, registrace a prezence, časomíra a jak si finalisté rozdělí výherní bank.",
  lead: "{cup} je týdenní turnaj {site}: živý vyřazovací turnaj, kterého se může zúčastnit každý hráč s účtem. Startovné i výhry jsou zlaté mince, virtuální měna hry bez skutečné hodnoty.",
  contents: "Obsah",
  starts: "Začíná každý týden",
  patrons: "Do začátku může každý hráč s účtem přispět mincemi: polovina jde na výhry, polovina mizí ze hry. Patroni nosí odznak až do konce finále a zůstane jim emblém a trofej. Pokud se turnaj zruší, vrátí se každá mince.",
  play: "Otevřít turnaj ve hře",
  footer: "{cup} je součástí {site}, bezplatné prohlížečové hry s otevřeným zdrojovým kódem.",
  shareImageAlt: "{cup}: přehled turnaje s otevřenou registrací, na kterém je odpočet do příštího startu, výherní bank a jeho rozdělení mezi finalisty, cesta z předkola do finále a emblém Weekly Cup."
} as const satisfies CupPageMessages;
