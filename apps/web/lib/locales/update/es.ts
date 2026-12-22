import type { UpdateMessages } from "./types";

export const es: UpdateMessages = {
  countdown: "Actualización en {time}.",
  newGames: "Las partidas nuevas empezarán después.",
  updating: "Actualizando…",
  updated: "Actualizado a la versión {version}",
  minutesLeft: { one: "Actualización en {count} minuto.", other: "Actualización en {count} minutos." },
  startLater: "Las partidas nuevas empezarán después de la actualización.",
  cancelled: "La partida se canceló por una actualización.",
  cancelledRefund: "La partida se canceló por una actualización. Se devolvió la cuota de entrada.",
  roomGone: "Esa sala ya no existe. Has vuelto a la sala de espera."
};
