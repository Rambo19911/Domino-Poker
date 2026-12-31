import type { TeamsPageMessages } from "./types";

export const no = {
  title: "Teams i {site}: Én kasse, én krystall, felles bonuser",
  description: "Slik fungerer lag i {site}, et gratis dominospill i nettleseren: å opprette et lag, felles kasse, krystallen som vokser, og bonusene den gir.",
  lead: "I {site} kan opptil {members} spillere danne et lag. De deler en kasse med mynter og en krystall som vokser og åpner bonuser for dem alle.",
  contents: "Innhold",
  coins: "Myntene er lekepenger. De kan ikke kjøpes eller selges og har ingen verdi utenfor spillet.",
  play: "Åpne Teams",
  footer: "Teams er en del av {site}, et gratis nettleserspill med åpen kildekode.",
  crestImageAlt: "Ti dominobrikker i en halvsirkel rundt våpenskjoldet til et lag: en gyllen ugle på et grønt skjold.",
  bankImageAlt: "Et åpent pengeskap fullt av gullmynter, med enda flere strødd utover et bord av svart marmor.",
  crystalImageAlt: "En stor fiolett krystall med en gullkrone, og mindre blå og grønne krystaller rundt den, på en sokkel av svart marmor.",
  bonusesImageAlt: "En dominobrikke på et rundt bord av svart marmor: fiolette, blå og grønne krystaller spruter ut rundt den.",
  rankImageAlt: "Et podium av svart marmor med våpenskjoldene til tre lag: en gyllen ugle på det øverste trinnet under en bue av ti dominobrikker, en løve til venstre og en drage til høyre.",
  shareImageAlt: "En stor fiolett krystall med en gullkrone på en sokkel av svart marmor, og rundt den små bilder av de ti bonusene dens.",
  tableImageAlt: "Teams-skjermen: kassen, forespørsler og medlemmer til venstre, krystallen med de ti bonusene sine i midten og lagpraten til høyre.",
  tableImageCaption: "Teams-skjermen: kasse og medlemmer, krystallen og praten."
} as const satisfies TeamsPageMessages;
