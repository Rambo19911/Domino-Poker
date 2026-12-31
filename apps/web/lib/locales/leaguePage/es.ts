import type { LeaguePageMessages } from "./types";

export const es = {
  title: "{league}: juego diario de dominó gratis en {site}",
  description: "Cómo funciona la liga semanal de {site}: una partida corta al día, las mismas fichas para todo el grupo, diez fichas como niveles y premio en monedas.",
  lead: "En la liga semanal de {site} juegas {rounds} rondas al día contra bots. Todos en tu grupo reciben las mismas fichas, así que se pueden comparar los resultados.",
  account: "Necesitas una cuenta gratuita para jugar en la liga.",
  contents: "Contenido",
  coins: "Las monedas son dinero ficticio. No se pueden comprar ni vender y no tienen valor fuera del juego.",
  play: "Abrir la liga",
  footer: "La {league} forma parte de {site}, un juego de navegador gratuito y de código abierto.",
  shareImageAlt: "Diez columnas negras y doradas en forma de escalera, con una ficha de dominó en cada una y una de ellas iluminada.",
  tableImageAlt: "La ventana de la liga: diez columnas con las fichas de los niveles, los puntos de la semana y la tabla del grupo.",
  tableImageCaption: "La ventana de la liga: los niveles, tu semana y tu grupo."
} as const satisfies LeaguePageMessages;
