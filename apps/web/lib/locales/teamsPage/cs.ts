import type { TeamsPageMessages } from "./types";

export const cs = {
  title: "Teams ve hře {site}: pokladna, krystal a společné bonusy",
  description: "Jak fungují týmy ve hře {site} (online domino zdarma v prohlížeči): založení týmu, společná pokladna, rostoucí krystal a jeho bonusy.",
  lead: "Ve hře {site} může až {members} hráčů vytvořit tým. Sdílejí pokladnu s mincemi a krystal, který roste a odemyká bonusy pro všechny.",
  contents: "Obsah",
  coins: "Mince jsou jen herní měna. Nelze je koupit ani prodat a mimo hru nemají žádnou hodnotu.",
  play: "Otevřít Teams",
  footer: "Teams je součástí bezplatné prohlížečové hry {site} s otevřeným zdrojovým kódem.",
  crestImageAlt: "Deset kamenů domina v půlkruhu kolem týmového erbu: zlatá sova na zeleném štítu.",
  bankImageAlt: "Otevřený trezor plný zlatých mincí a další rozsypané na stole z černého mramoru.",
  crystalImageAlt: "Velký fialový krystal se zlatou korunou, obklopený menšími modrými a zelenými krystaly, na podstavci z černého mramoru.",
  bonusesImageAlt: "Kámen domina na kulatém stole z černého mramoru: kolem něj tryskají fialové, modré a zelené krystaly.",
  rankImageAlt: "Pódium z černého mramoru s erby tří týmů: na nejvyšším stupni zlatá sova pod obloukem z deseti kamenů domina, vlevo lev a vpravo drak.",
  shareImageAlt: "Velký fialový krystal se zlatou korunou na podstavci z černého mramoru a kolem něj malé obrázky jeho deseti bonusů.",
  tableImageAlt: "Obrazovka Teams: vlevo pokladna, žádosti a členové, uprostřed krystal se svými deseti bonusy a vpravo týmový chat.",
  tableImageCaption: "Obrazovka Teams: pokladna a členové, krystal a chat."
} as const satisfies TeamsPageMessages;
