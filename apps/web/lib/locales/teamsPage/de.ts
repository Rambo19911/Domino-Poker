import type { TeamsPageMessages } from "./types";

export const de = {
  title: "Teams in {site}: Eine Kasse, ein Kristall, gemeinsame Boni",
  description: "So funktionieren Teams in {site}, einem kostenlosen Domino-Browsergame: Team erstellen, die gemeinsame Kasse, der wachsende Kristall und seine Boni.",
  lead: "In {site} können bis zu {members} Spieler ein Team bilden. Sie teilen sich eine Kasse mit Münzen und einen Kristall, der wächst und Boni für alle freischaltet.",
  contents: "Inhalt",
  coins: "Die Münzen sind Spielgeld. Sie können weder gekauft noch verkauft werden und haben außerhalb des Spiels keinen Wert.",
  play: "Teams öffnen",
  footer: "Teams ist Teil von {site}, einem kostenlosen Open-Source-Browsergame.",
  crestImageAlt: "Zehn Dominosteine im Halbkreis um ein Teamwappen: eine goldene Eule auf einem grünen Schild.",
  bankImageAlt: "Ein offener Tresor voller Goldmünzen; weitere liegen verstreut auf einem Tisch aus schwarzem Marmor.",
  crystalImageAlt: "Ein großer violetter Kristall mit einer goldenen Krone, umgeben von kleineren blauen und grünen Kristallen, auf einem Sockel aus schwarzem Marmor.",
  bonusesImageAlt: "Ein Dominostein auf einem runden Tisch aus schwarzem Marmor: Violette, blaue und grüne Kristalle schießen um ihn herum hervor.",
  rankImageAlt: "Ein Podest aus schwarzem Marmor mit den Wappen von drei Teams: eine goldene Eule auf der höchsten Stufe unter einem Bogen aus zehn Dominosteinen, links ein Löwe und rechts ein Drache.",
  shareImageAlt: "Ein großer violetter Kristall mit einer goldenen Krone auf einem Sockel aus schwarzem Marmor, umgeben von kleinen Bildern seiner zehn Boni.",
  tableImageAlt: "Der Teams-Bildschirm: links die Kasse, Anfragen und Mitglieder, in der Mitte der Kristall mit seinen zehn Boni und rechts der Team-Chat.",
  tableImageCaption: "Der Teams-Bildschirm: Kasse und Mitglieder, der Kristall und der Chat."
} as const satisfies TeamsPageMessages;
