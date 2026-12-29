import type { TeamsPageMessages } from "./types";

export const de = {
  title: "Teams in {site}: Eine Kasse, ein Kristall, gemeinsame Boni",
  titleFirst: "Teams in {site}: Zehn Spieler, eine Kasse, ein Wappen",
  description: "So funktionieren Teams in {site}, einem kostenlosen Domino-Browsergame: Team erstellen, die gemeinsame Kasse, der wachsende Kristall und seine Boni.",
  descriptionFirst: "So funktionieren Teams in {site}, einem kostenlosen Domino-Browsergame: Team erstellen, das Wappen, die gemeinsame Kasse und der Team-Chat.",
  lead: "In {site} können bis zu {members} Spieler ein Team bilden. Sie teilen sich eine Kasse mit Münzen und einen Kristall, der wächst und Boni für alle freischaltet.",
  leadFirst: "In {site} können bis zu {members} Spieler ein Team mit einem Wappen, einer gemeinsamen Kasse für Münzen und einem eigenen Chat bilden.",
  leadCrystal: "In {site} können bis zu {members} Spieler ein Team bilden. Sie teilen sich eine Kasse mit Münzen und einen Kristall, der wächst und Münzen in die Kasse zahlt.",
  contents: "Inhalt",
  coins: "Die Münzen sind Spielgeld. Sie können weder gekauft noch verkauft werden und haben außerhalb des Spiels keinen Wert.",
  play: "Teams öffnen",
  footer: "Teams ist Teil von {site}, einem kostenlosen Open-Source-Browsergame.",
  crestImageAlt: "Zehn Dominosteine im Halbkreis um ein Teamwappen: eine goldene Eule auf einem grünen Schild.",
  bankImageAlt: "Ein offener Tresor voller Goldmünzen; weitere liegen verstreut auf einem Tisch aus schwarzem Marmor.",
  shareImageAlt: "Ein großer Kristall auf einem Marmorsockel mit dem Teamwappen, umgeben von kleinen Bildern seiner Boni.",
  shareImageAltFirst: "Das Wappen eines Teams: eine goldene Eule auf einem Schild, auf einem Sockel aus schwarzem Marmor zwischen grünen Säulen.",
  shareImageAltCrystal: "Ein großer Kristall auf einem Marmorsockel mit dem Teamwappen.",
  tableImageAlt: "Der Teams-Bildschirm: links die Kasse, Anfragen und Mitglieder, in der Mitte der Kristall und rechts der Team-Chat.",
  tableImageAltFirst: "Der Teams-Bildschirm: links die Kasse, Anfragen und Mitglieder, in der Mitte das Teamwappen und rechts der Team-Chat.",
  tableImageCaption: "Der Teams-Bildschirm: Kasse und Mitglieder, der Kristall und der Chat.",
  tableImageCaptionFirst: "Der Teams-Bildschirm: Kasse und Mitglieder, das Wappen und der Chat."
} as const satisfies TeamsPageMessages;
