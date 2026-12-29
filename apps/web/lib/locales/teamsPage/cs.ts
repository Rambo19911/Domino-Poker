import type { TeamsPageMessages } from "./types";

export const cs = {
  title: "Teams ve hře {site}: pokladna, krystal a společné bonusy",
  titleFirst: "Teams ve hře {site}: deset hráčů, jedna pokladna, jeden erb",
  description: "Jak fungují týmy ve hře {site} (online domino zdarma v prohlížeči): založení týmu, společná pokladna, rostoucí krystal a jeho bonusy.",
  descriptionFirst: "Jak fungují týmy ve hře {site} (online domino zdarma v prohlížeči): založení týmu, erb, společná pokladna a týmový chat.",
  lead: "Ve hře {site} může až {members} hráčů vytvořit tým. Sdílejí pokladnu s mincemi a krystal, který roste a odemyká bonusy pro všechny.",
  leadFirst: "Ve hře {site} může až {members} hráčů vytvořit tým s erbem, společnou pokladnou na mince a vlastním chatem.",
  leadCrystal: "Ve hře {site} může až {members} hráčů vytvořit tým. Sdílejí pokladnu s mincemi a krystal, který roste a vyplácí mince do pokladny.",
  contents: "Obsah",
  coins: "Mince jsou jen herní měna. Nelze je koupit ani prodat a mimo hru nemají žádnou hodnotu.",
  play: "Otevřít Teams",
  footer: "Teams je součástí bezplatné prohlížečové hry {site} s otevřeným zdrojovým kódem.",
  crestImageAlt: "Deset kamenů domina v půlkruhu kolem týmového erbu: zlatá sova na zeleném štítu.",
  bankImageAlt: "Otevřený trezor plný zlatých mincí a další rozsypané na stole z černého mramoru.",
  shareImageAlt: "Velký krystal na mramorovém podstavci s týmovým erbem, obklopený malými obrázky jeho bonusů.",
  shareImageAltFirst: "Týmový erb: zlatá sova na štítu, na podstavci z černého mramoru mezi zelenými sloupy.",
  shareImageAltCrystal: "Velký krystal na mramorovém podstavci s týmovým erbem.",
  tableImageAlt: "Obrazovka Teams: vlevo pokladna, žádosti a členové, uprostřed krystal a vpravo týmový chat.",
  tableImageAltFirst: "Obrazovka Teams: vlevo pokladna, žádosti a členové, uprostřed týmový erb a vpravo týmový chat.",
  tableImageCaption: "Obrazovka Teams: pokladna a členové, krystal a chat.",
  tableImageCaptionFirst: "Obrazovka Teams: pokladna a členové, erb a chat."
} as const satisfies TeamsPageMessages;
