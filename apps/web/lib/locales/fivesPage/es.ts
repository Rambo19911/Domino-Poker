import type { FivesPageMessages } from "./types";

export const es = {
  title: "Reglas del dominó All Fives: cómo jugar online",
  description: "Cómo jugar a All Fives online: extremos abiertos, el pivote, puntos por múltiplos de cinco, quedarse sin fichas, rondas bloqueadas y el final de la partida.",
  lead: "All Fives: encaja fichas en los extremos abiertos, puntúa siempre que sumen un múltiplo de cinco y juega a los puntos que elijas, de {min} a {max}, contra bots o jugadores reales.",
  contents: "Contenido",
  play: "Jugar a {game}",
  footer: "{game} forma parte de {site}, un juego de navegador gratuito y de código abierto.",
  shareImageAlt: "Una mesa de All Fives a mitad de ronda: fichas colocadas en cruz con un número en cada extremo abierto, la mano del jugador en la parte inferior y el emblema de All Fives.",
  tableImageAlt: "Una mesa de All Fives contra tres bots: fichas colocadas desde el pivote en cuatro direcciones, un número en cada extremo abierto, su suma sobre la mano y los puntos de los cuatro jugadores a la derecha.",
  tableImageCaption: "La mesa: el número en cada extremo indica lo que cuenta ahora y la suma decide si la siguiente ficha puntúa."
} as const satisfies FivesPageMessages;
