import type { TeamsPageMessages } from "./types";

export const de = {
  title: "Teams in {site}: Eine Kasse, ein Kristall, gemeinsame Boni",
  titleFirst: "Teams in {site}: Zehn Spieler, eine Kasse, ein Wappen",
  description: "So funktionieren Teams in {site}, einem kostenlosen Domino-Browsergame: Team erstellen, die gemeinsame Kasse, der wachsende Kristall und seine Boni.",
  descriptionFirst: "So funktionieren Teams in {site}, einem kostenlosen Domino-Browsergame: Team erstellen, das Wappen, die gemeinsame Kasse und der Team-Chat.",
  lead: "In {site} können bis zu {members} Spieler ein Team bilden. Sie teilen sich eine Kasse mit Münzen und einen Kristall, der wächst und Boni für alle freischaltet.",
  leadCrystal: "In {site} können bis zu {members} Spieler ein Team bilden. Sie teilen sich eine Kasse mit Münzen und einen Kristall, der wächst und Münzen in die Kasse zahlt.",
  contents: "Inhalt",
  coins: "Die Münzen sind Spielgeld. Sie können weder gekauft noch verkauft werden und haben außerhalb des Spiels keinen Wert.",
  play: "Teams öffnen",
  footer: "Teams ist Teil von {site}, einem kostenlosen Open-Source-Browsergame.",
  crestImageAlt: "Zehn Dominosteine im Halbkreis um ein Teamwappen: eine goldene Eule auf einem grünen Schild.",
  bankImageAlt: "Ein offener Tresor voller Goldmünzen; weitere liegen verstreut auf einem Tisch aus schwarzem Marmor.",
  crystalImageAlt: "Ein großer violetter Kristall mit einer goldenen Krone, umgeben von kleineren blauen und grünen Kristallen, auf einem Sockel aus schwarzem Marmor.",
  shareImageAlt: "Ein großer Kristall auf einem Marmorsockel mit dem Teamwappen, umgeben von kleinen Bildern seiner Boni.",
  shareImageAltCrystal: "Ein großer grüner Kristall mit einem Dominostein darin, auf einem Sockel aus schwarzem Marmor und Gold zwischen Säulen.",
  tableImageAlt: "Der Teams-Bildschirm: links die Kasse, Anfragen und Mitglieder, in der Mitte der Kristall und rechts der Team-Chat.",
  tableImageCaption: "Der Teams-Bildschirm: Kasse und Mitglieder, der Kristall und der Chat."
} as const satisfies TeamsPageMessages;
