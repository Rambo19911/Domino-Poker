import type { TeamsPageMessages } from "./types";

export const cs = {
  title: "Teams ve hře {site}: pokladna, krystal a společné bonusy",
  titleFirst: "Teams ve hře {site}: deset hráčů, jedna pokladna, jeden erb",
  description: "Jak fungují týmy ve hře {site} (online domino zdarma v prohlížeči): založení týmu, společná pokladna, rostoucí krystal a jeho bonusy.",
  descriptionFirst: "Jak fungují týmy ve hře {site} (online domino zdarma v prohlížeči): založení týmu, erb, společná pokladna a týmový chat.",
  lead: "Ve hře {site} může až {members} hráčů vytvořit tým. Sdílejí pokladnu s mincemi a krystal, který roste a odemyká bonusy pro všechny.",
  leadCrystal: "Ve hře {site} může až {members} hráčů vytvořit tým. Sdílejí pokladnu s mincemi a krystal, který roste a vyplácí mince do pokladny.",
  contents: "Obsah",
  coins: "Mince jsou jen herní měna. Nelze je koupit ani prodat a mimo hru nemají žádnou hodnotu.",
  play: "Otevřít Teams",
  footer: "Teams je součástí bezplatné prohlížečové hry {site} s otevřeným zdrojovým kódem.",
  crestImageAlt: "Deset kamenů domina v půlkruhu kolem týmového erbu: zlatá sova na zeleném štítu.",
  bankImageAlt: "Otevřený trezor plný zlatých mincí a další rozsypané na stole z černého mramoru.",
  crystalImageAlt: "Velký fialový krystal se zlatou korunou, obklopený menšími modrými a zelenými krystaly, na podstavci z černého mramoru.",
  shareImageAlt: "Velký krystal na mramorovém podstavci s týmovým erbem, obklopený malými obrázky jeho bonusů.",
  shareImageAltCrystal: "Velký zelený krystal s kamenem domina uvnitř, na podstavci z černého mramoru a zlata mezi sloupy.",
  tableImageAlt: "Obrazovka Teams: vlevo pokladna, žádosti a členové, uprostřed krystal a vpravo týmový chat.",
  tableImageCaption: "Obrazovka Teams: pokladna a členové, krystal a chat."
} as const satisfies TeamsPageMessages;
