import type { UpdateMessages } from "./types";

export const no: UpdateMessages = {
  countdown: "Oppdatering om {time}.",
  newGames: "Nye spill starter etter den.",
  updating: "Oppdaterer…",
  updated: "Oppdatert til {version}",
  minutesLeft: { one: "Oppdatering om {count} minutt.", other: "Oppdatering om {count} minutter." },
  startLater: "Nye spill starter etter oppdateringen.",
  cancelled: "Spillet ble avbrutt på grunn av en oppdatering.",
  cancelledRefund: "Spillet ble avbrutt på grunn av en oppdatering. Inngangsavgiften ble gitt tilbake.",
  roomGone: "Det rommet finnes ikke lenger. Du er tilbake i lobbyen."
};
