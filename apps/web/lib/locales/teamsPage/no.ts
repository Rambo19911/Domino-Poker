import type { TeamsPageMessages } from "./types";

export const no = {
  title: "Teams i {site}: Én kasse, én krystall, felles bonuser",
  titleFirst: "Teams i {site}: Ti spillere, én kasse, ett våpenskjold",
  description: "Slik fungerer lag i {site}, et gratis dominospill i nettleseren: å opprette et lag, felles kasse, krystallen som vokser, og bonusene den gir.",
  descriptionFirst: "Slik fungerer lag i {site}, et gratis dominospill i nettleseren: å opprette et lag, våpenskjold, felles kasse og lagprat.",
  lead: "I {site} kan opptil {members} spillere danne et lag. De deler en kasse med mynter og en krystall som vokser og åpner bonuser for dem alle.",
  leadCrystal: "I {site} kan opptil {members} spillere danne et lag. De deler en kasse med mynter og en krystall som vokser og betaler ut mynter til kassen.",
  contents: "Innhold",
  coins: "Myntene er lekepenger. De kan ikke kjøpes eller selges og har ingen verdi utenfor spillet.",
  play: "Åpne Teams",
  footer: "Teams er en del av {site}, et gratis nettleserspill med åpen kildekode.",
  crestImageAlt: "Ti dominobrikker i en halvsirkel rundt våpenskjoldet til et lag: en gyllen ugle på et grønt skjold.",
  bankImageAlt: "Et åpent pengeskap fullt av gullmynter, med enda flere strødd utover et bord av svart marmor.",
  crystalImageAlt: "En stor fiolett krystall med en gullkrone, og mindre blå og grønne krystaller rundt den, på en sokkel av svart marmor.",
  shareImageAlt: "En stor krystall på en marmorsokkel med lagets våpenskjold, omgitt av små bilder av bonusene.",
  shareImageAltCrystal: "En stor grønn krystall med en dominobrikke inni, på en sokkel av svart marmor og gull mellom søyler.",
  tableImageAlt: "Teams-skjermen: kassen, forespørsler og medlemmer til venstre, krystallen i midten og lagpraten til høyre.",
  tableImageCaption: "Teams-skjermen: kasse og medlemmer, krystallen og praten."
} as const satisfies TeamsPageMessages;
