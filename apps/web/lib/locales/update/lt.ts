import type { UpdateMessages } from "./types";

export const lt: UpdateMessages = {
  countdown: "Atnaujinimas po {time}.",
  newGames: "Nauji žaidimai prasidės po jo.",
  updating: "Atnaujiname…",
  updated: "Atnaujinta į {version}",
  minutesLeft: { one: "Atnaujinimas po {count} minutės.", few: "Atnaujinimas po {count} minučių.", other: "Atnaujinimas po {count} minučių." },
  startLater: "Nauji žaidimai prasidės po atnaujinimo.",
  cancelled: "Žaidimas atšauktas dėl atnaujinimo.",
  cancelledRefund: "Žaidimas atšauktas dėl atnaujinimo. Dalyvio mokestis grąžintas.",
  roomGone: "Šio kambario nebėra. Grįžote į vestibiulį."
};
