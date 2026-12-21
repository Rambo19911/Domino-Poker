import type { ClassicPageMessages } from "./types";

/** The public Classic Domino rules page's own texts, Spanish. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const es = {
  title: "Reglas de Classic Domino — cómo jugar al dominó clásico en línea",
  description: "Cómo jugar a Classic Domino, el dominó clásico para cuatro: el reparto, quién empieza, turnos y pases, ronda bloqueada, puntos, salas abiertas y el bote.",
  lead: "Classic Domino: coloca tus fichas en los extremos abiertos de la línea, quédate sin fichas antes que nadie y juega hasta los puntos que elijas, de {min} a {max}, contra bots o jugadores reales.",
  contents: "Contenido",
  play: "Jugar a {game}",
  footer: "{game} forma parte de {site}, un juego de navegador gratuito y de código abierto.",
  shareImageAlt: "La mesa de Domino Poker en plena ronda: cuatro manos de dominó alrededor de una mesa verde, la baza en el centro, el marcador de la ronda y el emblema de Domino Poker."
} as const satisfies ClassicPageMessages;
