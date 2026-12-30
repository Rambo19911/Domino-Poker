import type { TeamsPageMessages } from "./types";

export const fi = {
  title: "Teams: yksi kassa, kristalli ja yhteiset bonukset – {site}",
  titleFirst: "Teams: kymmenen pelaajaa, yksi kassa, yksi vaakuna – {site}",
  description: "Näin joukkueet toimivat {site} -dominopelissä, ilmaisessa selainpelissä: joukkueen luominen, yhteinen kassa, kasvava kristalli ja sen bonukset.",
  descriptionFirst: "Näin joukkueet toimivat {site} -dominopelissä, ilmaisessa selainpelissä: joukkueen luominen, vaakuna, yhteinen kassa ja joukkuekeskustelu.",
  lead: "{site} -pelissä jopa {members} pelaajaa voi muodostaa joukkueen. Heillä on yhteinen kolikkokassa ja kristalli, joka kasvaa ja avaa bonuksia kaikille.",
  leadCrystal: "{site} -pelissä jopa {members} pelaajaa voi muodostaa joukkueen. Heillä on yhteinen kolikkokassa ja kristalli, joka kasvaa ja tuottaa kolikoita kassaan.",
  contents: "Sisältö",
  coins: "Kolikot ovat leikkirahaa. Niitä ei voi ostaa tai myydä, eikä niillä ole arvoa pelin ulkopuolella.",
  play: "Avaa Teams",
  footer: "Teams on osa ilmaista avoimen lähdekoodin {site} -selainpeliä.",
  crestImageAlt: "Kymmenen dominolaattaa puolikaaressa joukkueen vaakunan ympärillä: kultainen pöllö vihreällä kilvellä.",
  bankImageAlt: "Avoin kassakaappi on täynnä kultakolikoita, ja niitä on levinnyt myös mustalle marmoripöydälle.",
  crystalImageAlt: "Suuri violetti kristalli, jossa on kultainen kruunu, ja sen ympärillä pienempiä sinisiä ja vihreitä kristalleja mustalla marmorijalustalla.",
  shareImageAlt: "Suuri kristalli marmorijalustalla, jossa on joukkueen vaakuna, ja ympärillä pieniä kuvia kristallin bonuksista.",
  shareImageAltCrystal: "Suuri vihreä kristalli, jonka sisällä on dominolaatta, mustasta marmorista ja kullasta tehdyllä jalustalla pylväiden välissä.",
  tableImageAlt: "Teams-näkymä: vasemmalla kassa, pyynnöt ja jäsenet, keskellä kristalli ja oikealla joukkuekeskustelu.",
  tableImageCaption: "Teams-näkymä: kassa ja jäsenet, kristalli sekä keskustelu."
} as const satisfies TeamsPageMessages;
