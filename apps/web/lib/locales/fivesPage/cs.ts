import type { FivesPageMessages } from "./types";

export const cs = {
  title: "Pravidla domina All Fives — jak hrát online",
  description: "Jak hrát domino All Fives online: otevřené konce, křižovatka, body za násobky pěti, položení posledního kamene, zablokovaná kola a konec zápasu.",
  lead: "All Fives: přikládejte k otevřeným koncům, bodujte, kdykoli jejich součet dá násobek pěti, a hrajte do zvoleného počtu bodů, od {min} do {max}, proti botům nebo skutečným hráčům.",
  contents: "Obsah",
  play: "Hrát {game}",
  footer: "{game} je součástí bezplatné prohlížečové hry {site} s otevřeným zdrojovým kódem.",
  shareImageAlt: "Stůl All Fives uprostřed kola: kameny položené do kříže s číslem u každého otevřeného konce, kameny hráče podél spodního okraje a znak All Fives.",
  tableImageAlt: "Stůl All Fives ve hře proti třem botům: kameny položené od křižovatky do čtyř směrů, číslo u každého otevřeného konce, jejich součet nad kameny v ruce a vpravo body všech čtyř hráčů.",
  tableImageCaption: "Stůl: číslo u každého konce ukazuje jeho aktuální hodnotu a součet rozhoduje, zda další kámen přinese body."
} as const satisfies FivesPageMessages;
