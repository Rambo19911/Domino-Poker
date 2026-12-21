import type { CupPageMessages } from "./types";

/** The public Weekly Cup page's own texts, German. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const de = {
  title: "{cup} — das wöchentliche Turnier von {site}",
  description: "Das wöchentliche Turnier von {site}: wie das K.-o.-Turnier in Echtzeit abläuft, Registrierung und Check-in, die Zeiten und die Verteilung des Preispools.",
  lead: "Die {cup} ist das wöchentliche Turnier von {site}: ein K.-o.-Turnier in Echtzeit, an dem jeder Spieler mit einem Konto teilnehmen kann. Startgeld und Preise sind Goldmünzen, die virtuelle Währung des Spiels ohne realen Wert.",
  contents: "Inhalt",
  starts: "Beginnt jede Woche",
  play: "Das Turnier im Spiel öffnen",
  footer: "Die {cup} gehört zu {site}, einem kostenlosen Open-Source-Browserspiel.",
  shareImageAlt: "{cup}: die Übersicht des Turniers bei offener Registrierung mit dem Countdown bis zum nächsten Start, dem Preispool und seiner Verteilung unter den Finalisten, dem Weg von der Vorrunde ins Finale und dem Emblem „Weekly Cup“."
} as const satisfies CupPageMessages;
