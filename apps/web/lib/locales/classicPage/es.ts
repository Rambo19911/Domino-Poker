import type { ClassicPageMessages } from "./types";

/** The public Classic Domino rules page's own texts, Spanish. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const es = {
  title: "Reglas de Classic Domino — cómo jugar al dominó clásico en línea",
  description: "Cómo jugar a Classic Domino, el dominó clásico para cuatro: el reparto, quién empieza, turnos y pases, ronda bloqueada, puntos, salas abiertas y el bote.",
  lead: "Classic Domino: coloca tus fichas en los extremos abiertos de la línea, quédate sin fichas antes que nadie y juega hasta los puntos que elijas, de {min} a {max}, contra bots o jugadores reales.",
  contents: "Contenido",
  play: "Jugar a {game}",
  footer: "{game} forma parte de {site}, un juego de navegador gratuito y de código abierto.",
  shareImageAlt: "Una mesa de Classic Domino en plena ronda: la línea de fichas en el centro, la mano del jugador abajo, el marcador con los extremos abiertos y el emblema de Classic Domino.",
  tableImageAlt: "Una mesa de Classic Domino contra tres bots: seis fichas en línea en el centro, la mano del jugador abajo con las fichas jugables resaltadas y el marcador que muestra los extremos abiertos.",
  tableImageCaption: "La mesa: la línea crece por ambos extremos, y el marcador muestra qué números se pueden jugar a continuación."
} as const satisfies ClassicPageMessages;
