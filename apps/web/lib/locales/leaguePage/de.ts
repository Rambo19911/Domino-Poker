import type { LeaguePageMessages } from "./types";

export const de = {
  title: "{league}: Kostenloses tägliches Dominospiel in {site}",
  description: "So funktioniert die Wochenliga von {site}: ein kurzes Spiel am Tag, dieselben Steine für die ganze Gruppe, zehn Steine als Stufen und Münzen als Preis.",
  lead: "In der Wochenliga von {site} spielst du täglich {rounds} Runden gegen Bots. Alle in deiner Gruppe bekommen dieselben Steine, sodass die Ergebnisse vergleichbar sind.",
  account: "Du brauchst ein kostenloses Konto, um in der Liga zu spielen.",
  contents: "Inhalt",
  coins: "Die Münzen sind Spielgeld. Sie können weder gekauft noch verkauft werden und haben außerhalb des Spiels keinen Wert.",
  play: "Liga öffnen",
  footer: "Die {league} ist Teil von {site}, einem kostenlosen Open-Source-Browserspiel.",
  shareImageAlt: "Zehn schwarz-goldene Säulen wie eine Treppe, auf jeder ein Dominostein, eine davon beleuchtet.",
  tableImageAlt: "Das Ligafenster: zehn Säulen mit den Steinen der Stufen, die Punkte der Woche und die Tabelle der Gruppe.",
  tableImageCaption: "Das Ligafenster: die Stufen, deine Woche und deine Gruppe."
} as const satisfies LeaguePageMessages;
