import type { LeaguePageMessages } from "./types";

export const fi = {
  title: "{league}: ilmainen päivittäinen dominopeli – {site}",
  description: "Näin {site} -selainpelin viikkoliiga toimii: yksi lyhyt peli päivässä, samat laatat koko ryhmälle, kymmenen laattaa tasoina ja palkinto kolikoina.",
  lead: "{site} -pelin viikkoliigassa pelaat {rounds} kierrosta päivässä botteja vastaan. Kaikki ryhmässäsi saavat samat laatat, joten tuloksia voidaan vertailla.",
  account: "Liigassa pelaamiseen tarvitset ilmaisen tilin.",
  contents: "Sisältö",
  coins: "Kolikot ovat leikkirahaa. Niitä ei voi ostaa tai myydä, eikä niillä ole arvoa pelin ulkopuolella.",
  play: "Avaa liiga",
  footer: "{league} on osa ilmaista avoimen lähdekoodin {site} -selainpeliä.",
  shareImageAlt: "Kymmenen mustakultaista pylvästä portaiden tapaan, jokaisen päällä dominolaatta, yksi niistä valaistuna.",
  tableImageAlt: "Liigaikkuna: kymmenen pylvästä tasojen laattoineen, viikon pisteet ja ryhmän taulukko.",
  tableImageCaption: "Liigaikkuna: tasot, viikkosi ja ryhmäsi."
} as const satisfies LeaguePageMessages;
