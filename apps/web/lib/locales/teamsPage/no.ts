import type { TeamsPageMessages } from "./types";

export const no = {
  title: "Teams i {site}: Én kasse, én krystall, felles bonuser",
  titleFirst: "Teams i {site}: Ti spillere, én kasse, ett våpenskjold",
  description: "Slik fungerer lag i {site}, et gratis dominospill i nettleseren: å opprette et lag, felles kasse, krystallen som vokser, og bonusene den gir.",
  descriptionFirst: "Slik fungerer lag i {site}, et gratis dominospill i nettleseren: å opprette et lag, våpenskjold, felles kasse og lagprat.",
  lead: "I {site} kan opptil {members} spillere danne et lag. De deler en kasse med mynter og en krystall som vokser og åpner bonuser for dem alle.",
  leadFirst: "I {site} kan opptil {members} spillere danne et lag med et våpenskjold, en felles kasse med mynter og en egen lagprat.",
  leadCrystal: "I {site} kan opptil {members} spillere danne et lag. De deler en kasse med mynter og en krystall som vokser og betaler ut mynter til kassen.",
  contents: "Innhold",
  coins: "Myntene er lekepenger. De kan ikke kjøpes eller selges og har ingen verdi utenfor spillet.",
  play: "Åpne Teams",
  footer: "Teams er en del av {site}, et gratis nettleserspill med åpen kildekode.",
  crestImageAlt: "Ti dominobrikker i en halvsirkel rundt våpenskjoldet til et lag: en gyllen ugle på et grønt skjold.",
  bankImageAlt: "Et åpent pengeskap fullt av gullmynter, med enda flere strødd utover et bord av svart marmor.",
  shareImageAlt: "En stor krystall på en marmorsokkel med lagets våpenskjold, omgitt av små bilder av bonusene.",
  shareImageAltFirst: "Våpenskjoldet til et lag: en gyllen ugle på et skjold, på en sokkel av svart marmor mellom grønne søyler.",
  shareImageAltCrystal: "En stor krystall på en marmorsokkel med lagets våpenskjold.",
  tableImageAlt: "Teams-skjermen: kassen, forespørsler og medlemmer til venstre, krystallen i midten og lagpraten til høyre.",
  tableImageAltFirst: "Teams-skjermen: kassen, forespørsler og medlemmer til venstre, lagets våpenskjold i midten og lagpraten til høyre.",
  tableImageCaption: "Teams-skjermen: kasse og medlemmer, krystallen og praten.",
  tableImageCaptionFirst: "Teams-skjermen: kasse og medlemmer, våpenskjoldet og praten."
} as const satisfies TeamsPageMessages;
