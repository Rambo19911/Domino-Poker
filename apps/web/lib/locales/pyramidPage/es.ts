import type { PyramidPageMessages } from "./types";

export const es = {
  title: "Daily Pyramid: solitario de dominó gratis, un puzle al día",
  description: "Solitario de dominó gratis en tu navegador. Resuelve una pirámide de 28 fichas con parejas que sumen 12. Un nuevo puzle al día para todos y práctica ilimitada.",
  lead: "Daily Pyramid es un puzle de dominó para un jugador: {tiles} fichas boca arriba en {rows} filas, {pockets} huecos y una sola pregunta. ¿Cuántas reservas necesitas como mínimo?",
  contents: "Contenido",
  play: "Jugar a {game}",
  footer: "{game} forma parte de {site}, un juego de navegador gratuito y de código abierto.",
  shareImageAlt: "Una pirámide de fichas de dominó en siete filas sobre la mesa y el emblema de Daily Pyramid.",
  tableImageAlt: "Una pirámide de 28 fichas de dominó en siete filas, con la fila inferior libre, dos huecos vacíos debajo y los mejores resultados del día al lado.",
  tableImageCaption: "La mesa: las fichas libres están iluminadas, las tapadas están oscuras y los dos huecos esperan bajo la pirámide."
} as const satisfies PyramidPageMessages;
