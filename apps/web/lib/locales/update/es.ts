import type { UpdateMessages } from "./types";

export const es: UpdateMessages = {
  countdown: "Actualización en {time}.",
  newGames: "Las partidas multijugador nuevas empezarán después.",
  updating: "Actualizando…",
  updated: "Actualizado a la versión {version}",
  minutesLeft: { one: "Actualización en {count} minuto.", other: "Actualización en {count} minutos." },
  startLater: "Las partidas nuevas empezarán después de la actualización.",
  cancelled: "La partida se canceló por una actualización.",
  cancelledRefund: "La partida se canceló por una actualización. Se devolvió la cuota de entrada.",
  roomGone: "Esa sala ya no existe. Has vuelto a la sala de espera.",
  whatsNew: "Novedades",
  whatsNewUnread: "Novedades: hay algo que aún no has leído",
  currentVersion: "Versión actual: {version}",
  cameWith: "llegó con la {version}",
  sectionNew: "Nuevo",
  sectionFixes: "Correcciones",
  sectionChanges: "Cambios",
  smallThings: "Pequeñas mejoras y correcciones",
  showOlder: "Mostrar anteriores",
  newsLoading: "Cargando…",
  newsEmpty: "Aún no hay nada que leer aquí.",
  newsFailed: "No se pudo cargar la lista. Comprueba tu conexión e inténtalo de nuevo.",
  retry: "Intentar de nuevo"
};
