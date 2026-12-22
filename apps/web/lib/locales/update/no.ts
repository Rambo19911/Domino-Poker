import type { UpdateMessages } from "./types";

export const no: UpdateMessages = {
  countdown: "Oppdatering om {time}.",
  newGames: "Nye flerspillerspill starter etter den.",
  updating: "Oppdaterer…",
  updated: "Oppdatert til {version}",
  minutesLeft: { one: "Oppdatering om {count} minutt.", other: "Oppdatering om {count} minutter." },
  startLater: "Nye spill starter etter oppdateringen.",
  cancelled: "Spillet ble avbrutt på grunn av en oppdatering.",
  cancelledRefund: "Spillet ble avbrutt på grunn av en oppdatering. Inngangsavgiften ble gitt tilbake.",
  roomGone: "Det rommet finnes ikke lenger. Du er tilbake i lobbyen.",
  whatsNew: "Nyheter",
  whatsNewUnread: "Nyheter: du har ikke lest det siste ennå",
  currentVersion: "Nåværende versjon: {version}",
  cameWith: "kom med {version}",
  sectionNew: "Nytt",
  sectionFixes: "Rettelser",
  sectionChanges: "Endringer",
  smallThings: "Små forbedringer og rettelser",
  showOlder: "Vis eldre",
  newsLoading: "Laster…",
  newsEmpty: "Her er det ingenting å lese ennå.",
  newsFailed: "Kunne ikke laste listen. Sjekk tilkoblingen og prøv igjen.",
  retry: "Prøv igjen"
};
